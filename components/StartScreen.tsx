import React, { useState, useRef, useMemo } from 'react';
import type { Project } from '../types';
import {
  Plus,
  Upload,
  Trash2,
  Clock,
  ChevronRight,
  Box,
  Search,
  Layers,
  Shield,
  ArrowUpDown,
  Image as ImageIcon,
} from 'lucide-react';
import { useLanguage } from '../LanguageContext';
import { motion, AnimatePresence } from 'motion/react';

interface StartScreenProps {
  projects: Project[];
  onLoadProject: (projectId: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (projectId: string) => void;
  onImportProject: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onUpdateProjectIcon: (projectId: string, icon: string) => void;
  onOpenPrivacyPolicy?: () => void;
}

const GAME_ICONS = ['🎮', '👾', '🚀', '🧱', '🤠', '⚔️', '⚽', '🪄', '🏰', '💎', '🍎', '🦖', '👻', '👽', '👑', '🌟', '🐱', '🦊', '🦄', '🍕', '🚗', '✈️', '🏝️', '🌋', '🎯', '🎸', '🎨', '🧩', '🔑', '❤️'];
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const StartScreen: React.FC<StartScreenProps> = ({
  projects,
  onLoadProject,
  onCreateProject,
  onDeleteProject,
  onImportProject,
  onUpdateProjectIcon,
  onOpenPrivacyPolicy,
}) => {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [projectToConfirmDelete, setProjectToConfirmDelete] = useState<Project | null>(null);
  const [pickerProjectId, setPickerProjectId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? projects.filter((p) => p.name.toLowerCase().includes(q))
      : projects;

    return [...list].sort((a, b) =>
      sortBy === 'name'
        ? a.name.localeCompare(b.name)
        : b.lastModified - a.lastModified
    );
  }, [projects, searchQuery, sortBy]);

  return (
    <div className="flex flex-col md:flex-row h-screen bg-[#090a0f] text-gray-100 font-sans overflow-hidden select-none relative">
      {/* Subtle architectural background */}
      <div className="absolute inset-0 pointer-events-none studio-surface-grid opacity-35" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(700px circle at 82% 12%, rgba(99, 102, 241, 0.11), transparent 65%), radial-gradient(500px circle at 18% 88%, rgba(6, 182, 212, 0.06), transparent 65%)',
        }}
      />

      {/* Left Studio Rail */}
      <motion.aside
        initial={{ opacity: 0, x: -18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="w-full md:w-72 lg:w-80 bg-[#111319]/90 backdrop-blur-md border-b md:border-b-0 md:border-r border-white/[0.08] flex flex-col p-6 md:p-8 shrink-0 z-20"
      >
        <div className="flex items-center gap-3.5 mb-8 md:mb-12">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center shadow-[0_10px_30px_-8px_rgba(99,102,241,0.55)] ring-1 ring-white/20 shrink-0">
            <Box size={22} className="text-white" strokeWidth={2.1} />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold tracking-tight text-white leading-tight truncate">
              Return Game Engine
            </h1>
            <p className="text-[11px] font-medium text-indigo-300/80 tracking-wider uppercase">
              Estudio 2D &amp; 3D
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onCreateProject}
            className="group w-full flex items-center justify-between bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] text-white font-semibold py-3.5 px-4 rounded-xl shadow-[0_14px_30px_-10px_rgba(99,102,241,0.55)] transition-all whitespace-nowrap cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Plus size={18} className="shrink-0" />
              <span className="text-sm">Nuevo Proyecto</span>
            </span>
            <ChevronRight size={16} className="opacity-70 group-hover:translate-x-0.5 transition-transform" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-3 bg-[#171a23] hover:bg-[#1e222d] active:scale-[0.99] text-gray-200 font-medium py-3 px-4 rounded-xl border border-white/[0.08] hover:border-white/[0.16] transition-all whitespace-nowrap cursor-pointer"
          >
            <Upload size={16} className="text-indigo-400 shrink-0" />
            <span className="text-xs font-semibold tracking-wide">Importar Proyecto (.json)</span>
          </button>

          <input
            type="file"
            ref={fileInputRef}
            onChange={onImportProject}
            accept=".json"
            className="hidden"
          />
        </div>

        <div className="hidden md:flex flex-col gap-2 mt-10 pt-6 border-t border-white/[0.07] text-xs text-gray-400 leading-relaxed">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Flujo de trabajo
          </span>
          <p className="text-xs text-gray-400">
            Diseña escenas 2D/3D, programa con eventos visuales o RetScript y exporta en HTML5 o ZIP con compresión multimedia.
          </p>
        </div>

        <div className="mt-6 md:mt-auto pt-4 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-gray-500">
          <span>© 2026 Return Game Engine</span>
          {onOpenPrivacyPolicy && (
            <button
              type="button"
              onClick={onOpenPrivacyPolicy}
              className="flex items-center gap-1 text-gray-400 hover:text-gray-200 transition-colors cursor-pointer"
              title="Política de Privacidad"
            >
              <Shield size={12} />
              <span>Privacidad</span>
            </button>
          )}
        </div>
      </motion.aside>

      {/* Main Workspace */}
      <main
        className="flex-1 overflow-y-auto custom-scrollbar z-10"
        onClick={() => setPickerProjectId(null)}
      >
        <div className="max-w-5xl w-full mx-auto py-8 md:py-14 px-5 sm:px-8 lg:px-12">
          <motion.header
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.05, ease: EASE_OUT }}
            className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 mb-8 border-b border-white/[0.08]"
          >
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Proyectos Recientes
              </h2>
              <p className="mt-1 text-xs text-gray-400 tabular-nums">
                {projects.length === 1 ? '1 proyecto guardado' : `${projects.length} proyectos guardados`}
                {' · '}
                {sortBy === 'recent' ? 'Ordenados por última edición' : 'Ordenados alfabéticamente'}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 sm:w-56">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar proyecto..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-[#111319] border border-white/[0.08] focus:border-indigo-500 rounded-xl text-gray-200 placeholder-gray-500 outline-none transition-colors"
                />
              </div>

              <button
                type="button"
                onClick={() => setSortBy((prev) => (prev === 'recent' ? 'name' : 'recent'))}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111319] hover:bg-[#171a23] border border-white/[0.08] text-xs font-medium text-gray-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Cambiar orden de la lista"
              >
                <ArrowUpDown size={13} className="text-indigo-400" />
                <span>{sortBy === 'recent' ? 'Recientes' : 'A–Z'}</span>
              </button>
            </div>
          </motion.header>

          {/* Project Cards */}
          <div className="grid grid-cols-1 gap-3">
            <AnimatePresence mode="popLayout">
              {filteredProjects.map((project, idx) => {
                const scenesCount = project.data?.scenes?.length ?? 0;
                const objectsCount = (project.data?.scenes || []).reduce(
                  (acc, s) => acc + (s.gameObjects?.length || 0),
                  0
                );
                const assetsCount = project.data?.assets?.length ?? 0;

                return (
                  <motion.div
                    key={project.id}
                    layout
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{
                      duration: 0.32,
                      delay: Math.min(idx * 0.04, 0.25),
                      ease: EASE_OUT,
                    }}
                    onClick={() => onLoadProject(project.id)}
                    className="group relative bg-[#111319]/90 hover:bg-[#151822] border border-white/[0.08] hover:border-indigo-500/45 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer shadow-[0_10px_30px_-18px_rgba(0,0,0,0.8)]"
                  >
                    <div className="flex items-center gap-4 min-w-0 flex-1">
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPickerProjectId(pickerProjectId === project.id ? null : project.id);
                          }}
                          className="w-13 h-13 sm:w-14 sm:h-14 rounded-xl bg-[#171a23] border border-white/[0.09] hover:border-indigo-400/60 flex items-center justify-center text-2xl sm:text-3xl transition-transform duration-200 hover:scale-105 overflow-hidden cursor-pointer"
                          title="Cambiar icono del proyecto"
                        >
                          {project.icon &&
                          (project.icon.startsWith('data:image/') ||
                            project.icon.startsWith('http://') ||
                            project.icon.startsWith('https://')) ? (
                            <img
                              src={project.icon}
                              alt={project.name}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            project.icon || '🎮'
                          )}
                        </button>

                        <AnimatePresence>
                          {pickerProjectId === project.id && (
                            <motion.div
                              initial={{ opacity: 0, y: 6, scale: 0.96 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 4, scale: 0.96 }}
                              transition={{ duration: 0.18, ease: EASE_OUT }}
                              className="absolute top-16 left-0 bg-[#171a23] border border-white/[0.12] rounded-2xl shadow-2xl p-3.5 z-[100] w-64 flex flex-col gap-2.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="text-[11px] font-semibold text-gray-300 pb-1.5 border-b border-white/[0.08]">
                                Icono del proyecto
                              </div>
                              <div className="grid grid-cols-6 gap-1.5">
                                {GAME_ICONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onUpdateProjectIcon(project.id, emoji);
                                      setPickerProjectId(null);
                                    }}
                                    className={`w-8 h-8 rounded-lg text-lg flex items-center justify-center hover:bg-indigo-500/20 transition-colors cursor-pointer ${
                                      project.icon === emoji
                                        ? 'bg-indigo-600/35 ring-1 ring-indigo-400'
                                        : ''
                                    }`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                              <div className="pt-2 border-t border-white/[0.08]">
                                <label className="flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs cursor-pointer transition-colors font-semibold">
                                  <Upload size={13} />
                                  <span>Subir imagen</span>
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
                                            onUpdateProjectIcon(project.id, reader.result);
                                            setPickerProjectId(null);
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

                      <div className="min-w-0 flex-1">
                        <h3 className="font-display text-base sm:text-lg font-semibold text-gray-100 group-hover:text-white transition-colors truncate">
                          {project.name}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-gray-400 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} className="text-gray-500" />
                            {new Date(project.lastModified).toLocaleDateString()} ·{' '}
                            {new Date(project.lastModified).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span className="text-gray-600">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Layers size={12} className="text-indigo-400/80" />
                            {scenesCount} {scenesCount === 1 ? 'escena' : 'escenas'}
                          </span>
                          <span className="text-gray-600 hidden sm:inline">·</span>
                          <span className="hidden sm:inline">{objectsCount} objetos</span>
                          {assetsCount > 0 && (
                            <>
                              <span className="text-gray-600 hidden md:inline">·</span>
                              <span className="hidden md:inline-flex items-center gap-1">
                                <ImageIcon size={12} className="text-cyan-400/80" />
                                {assetsCount} recursos
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-gray-400 group-hover:text-indigo-300 transition-colors whitespace-nowrap">
                        Abrir
                        <ChevronRight
                          size={15}
                          className="group-hover:translate-x-0.5 transition-transform"
                        />
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProjectToConfirmDelete(project);
                        }}
                        className="p-2 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors cursor-pointer"
                        title={t('start.delete') || 'Eliminar proyecto'}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {filteredProjects.length === 0 && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="py-16 px-6 text-center border border-dashed border-white/[0.1] rounded-2xl bg-[#111319]/50"
              >
                <div className="w-12 h-12 bg-[#171a23] rounded-xl flex items-center justify-center mx-auto mb-4 border border-white/[0.08]">
                  {searchQuery ? (
                    <Search size={22} className="text-gray-400" />
                  ) : (
                    <Plus size={22} className="text-indigo-400" />
                  )}
                </div>
                <p className="text-sm font-semibold text-gray-200">
                  {searchQuery
                    ? `No se encontraron proyectos con "${searchQuery}"`
                    : 'Aún no tienes proyectos guardados'}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {searchQuery
                    ? 'Prueba con otro nombre o limpia el buscador.'
                    : 'Crea tu primer proyecto para empezar a construir escenas 2D o 3D.'}
                </p>
                {!searchQuery && (
                  <button
                    type="button"
                    onClick={onCreateProject}
                    className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>Crear Primer Proyecto</span>
                  </button>
                )}
              </motion.div>
            )}
          </div>
        </div>
      </main>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {projectToConfirmDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-black/75 flex items-center justify-center z-[100] p-4 backdrop-blur-sm"
            onClick={() => setProjectToConfirmDelete(null)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 12, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: 12, opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="bg-[#171a23] border border-white/[0.1] rounded-2xl shadow-2xl w-full max-w-sm p-6 select-none"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 bg-red-500/10 rounded-xl flex items-center justify-center mb-4 border border-red-500/20 mx-auto">
                <Trash2 size={22} className="text-red-400" />
              </div>
              <h2 className="font-display text-lg font-bold text-white text-center mb-1.5">
                ¿Eliminar proyecto?
              </h2>
              <p className="text-gray-400 text-xs mb-6 leading-relaxed text-center">
                Vas a eliminar <span className="text-white font-semibold">"{projectToConfirmDelete.name}"</span>. Esta acción no se puede deshacer.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setProjectToConfirmDelete(null)}
                  className="flex-1 py-2.5 bg-[#1e222d] hover:bg-[#262b38] text-gray-300 rounded-xl font-semibold text-xs transition-colors border border-white/[0.08] cursor-pointer"
                >
                  {t('common.cancel') || 'Cancelar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteProject(projectToConfirmDelete.id);
                    setProjectToConfirmDelete(null);
                  }}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl font-semibold text-xs transition-colors cursor-pointer"
                >
                  {t('common.delete') || 'Eliminar'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default StartScreen;
