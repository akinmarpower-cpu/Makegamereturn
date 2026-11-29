import React, { useState, useRef } from 'react';
import type { GameObject, Scene, GameAsset } from '../types';
import { 
  Box, 
  FolderOpen, 
  Plus, 
  Copy, 
  Trash2,
  ChevronRight, 
  ChevronDown, 
  Image as ImageIcon, 
  Music, 
  Video, 
  Layers,
  Settings,
  MoreVertical,
  Search,
  Eye,
  EyeOff,
  Lock,
  Cpu,
  Globe,
  Unlink,
  Sparkles,
  Scissors,
} from 'lucide-react';
import { useLanguage } from '../LanguageContext';
import SpritesheetModal, { type SpritesheetSliceResult } from './SpritesheetModal';
import { compressAudioBase64, compressVideoBase64, compressModel3DBase64, compressProjectAssets, measureProjectMediaStats } from '../services/exportService';
import {
  buildGlobalObjectTemplate,
  instantiateGlobalObject,
  reparentGameObjectUpdates,
  wouldCreateParentCycle,
} from '../utils/objectHierarchy';
import { createUniqueId } from '../utils/threeObjectBuilder';

const ObjectTreeItem: React.FC<{ 
    obj: GameObject, 
    level: number, 
    selectedId: number | null, 
    onSelect: (id: number) => void,
    onSetParent: (childId: number, parentId: number | null) => void,
    onSaveObjectAsGlobal?: (obj: GameObject) => void,
    hasChildren: boolean,
    isExpanded: boolean,
    onToggleExpand: (id: number) => void,
    onUpdateObject: (id: number, updates: Partial<GameObject>) => void
}> = ({ obj, level, selectedId, onSelect, onSetParent, onSaveObjectAsGlobal, hasChildren, isExpanded, onToggleExpand, onUpdateObject }) => {
    const [isDragTarget, setIsDragTarget] = useState(false);

    const handleDragStart = (e: React.DragEvent) => {
        e.dataTransfer.setData('application/game-object-id', obj.id.toString());
        e.dataTransfer.effectAllowed = 'copyMove';
        e.stopPropagation();
    };

    const handleDragOver = (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes('application/game-object-id')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (!isDragTarget) setIsDragTarget(true);
        }
    };

    const handleDragLeave = () => {
        if (isDragTarget) setIsDragTarget(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        setIsDragTarget(false);
        const childIdStr = e.dataTransfer.getData('application/game-object-id');
        if (!childIdStr) return;
        e.preventDefault();
        e.stopPropagation();
        const childId = Number(childIdStr);
        if (childId && !Number.isNaN(childId) && childId !== obj.id) {
            onSetParent(childId, obj.id);
        }
    };

    return (
        <div
            data-testid={`hierarchy-item-${obj.id}`}
            onClick={(e) => { e.stopPropagation(); onSelect(obj.id); }}
            draggable={true}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`group flex items-center h-7 px-1.5 mx-1.5 rounded-lg cursor-pointer select-none transition-colors ${
                isDragTarget
                    ? 'bg-emerald-500/25 text-white ring-1 ring-emerald-400/70'
                    : selectedId === obj.id
                        ? 'bg-indigo-500/20 text-white ring-1 ring-indigo-500/45'
                        : 'hover:bg-white/[0.05] text-gray-300'
            }`}
            style={{ paddingLeft: `${(level * 12) + 6}px` }}
        >
            <div className="w-4 flex items-center justify-center shrink-0">
                {hasChildren && (
                    <button 
                        onClick={(e) => { e.stopPropagation(); onToggleExpand(obj.id); }}
                        className="hover:text-white"
                    >
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                )}
            </div>
            
            <div className="w-5 h-5 flex items-center justify-center shrink-0 mx-1">
                {obj.imageUrl ? (
                    <img src={obj.imageUrl} className="w-4 h-4 object-contain rounded-sm" alt="" />
                ) : obj.isUI ? (
                    <Layers size={14} className="text-teal-400" />
                ) : obj.modelUrl || obj.shape3D ? (
                    <Box size={14} className="text-emerald-400" />
                ) : (
                    <Box size={14} className={obj.color === 'transparent' ? 'text-gray-600' : 'text-indigo-400'} />
                )}
            </div>

            <span className="text-[11px] font-medium truncate flex-grow mr-1">{obj.name}</span>
            {(obj.modelUrl || obj.shape3D) && !obj.isUI && (
                <span className="text-[8px] font-mono px-1 rounded bg-emerald-600/30 text-emerald-300 mr-1 shrink-0">3D</span>
            )}

            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 pr-1">
                {obj.parentId && (
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onSetParent(obj.id, null); }}
                        className="p-1 hover:text-amber-300 text-gray-500"
                        title="Desvincular del objeto padre"
                    >
                        <Unlink size={11} />
                    </button>
                )}
                {onSaveObjectAsGlobal && (
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onSaveObjectAsGlobal(obj); }}
                        className="p-1 hover:text-amber-300 text-gray-500"
                        title="Guardar idéntico como Objeto Global"
                    >
                        <Globe size={11} />
                    </button>
                )}
                <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onUpdateObject(obj.id, { visible: obj.visible === false }); }}
                    className={`p-1 hover:text-white ${obj.visible === false ? 'text-indigo-400' : 'text-gray-600'}`}
                    title={obj.visible === false ? 'Mostrar' : 'Ocultar'}
                >
                    {obj.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
                <MoreVertical size={12} className="text-gray-600" />
            </div>
        </div>
    );
};

const ObjectTree: React.FC<{
    objects: GameObject[],
    parentId: number | null,
    selectedId: number | null,
    onSelect: (id: number) => void,
    onSetParent: (childId: number, parentId: number | null) => void,
    onSaveObjectAsGlobal?: (obj: GameObject) => void,
    onUpdateObject: (id: number, updates: Partial<GameObject>) => void,
    level: number,
    expandedIds: Set<number>,
    onToggleExpand: (id: number) => void
}> = ({ objects, parentId, selectedId, onSelect, onSetParent, onSaveObjectAsGlobal, onUpdateObject, level, expandedIds, onToggleExpand }) => {
    const children = objects.filter(o => (o.parentId || null) === parentId);
    if (children.length === 0) return null;

    return (
        <div>
            {children.map(obj => {
                const hasChildren = objects.some(o => o.parentId === obj.id);
                const isExpanded = expandedIds.has(obj.id);
                return (
                    <React.Fragment key={obj.id}>
                        <ObjectTreeItem 
                            obj={obj} 
                            level={level} 
                            selectedId={selectedId} 
                            onSelect={onSelect} 
                            onSetParent={onSetParent}
                            onSaveObjectAsGlobal={onSaveObjectAsGlobal}
                            hasChildren={hasChildren}
                            isExpanded={isExpanded}
                            onToggleExpand={onToggleExpand}
                            onUpdateObject={onUpdateObject}
                        />
                        {isExpanded && (
                            <ObjectTree 
                                objects={objects}
                                parentId={obj.id}
                                selectedId={selectedId}
                                onSelect={onSelect}
                                onSetParent={onSetParent}
                                onSaveObjectAsGlobal={onSaveObjectAsGlobal}
                                onUpdateObject={onUpdateObject}
                                level={level + 1}
                                expandedIds={expandedIds}
                                onToggleExpand={onToggleExpand}
                            />
                        )}
                    </React.Fragment>
                );
            })}
        </div>
    );
};

interface SceneHierarchyProps {
  scenes: Scene[];
  activeSceneId: string | null;
  onSelectScene: (id: string) => void;
  onAddScene: () => void;
  onCloneScene?: (id: string) => void;
  onDeleteScene?: (id: string) => void;
  objects: GameObject[];
  globalObjects?: GameObject[];
  onAddObject: (props?: Partial<GameObject>) => void;
  onAddObjectsBatch?: (objs: GameObject[]) => void;
  onSaveObjectAsGlobal?: (obj: GameObject) => void;
  onOpenGlobalObjects?: () => void;
  onDeleteGlobalObject?: (name: string) => void;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onUpdateObject: (id: number, updates: Partial<GameObject>) => void;
  assets: GameAsset[];
  onAddAsset: (asset: GameAsset) => void;
  onAddAssetsBatch?: (assets: GameAsset[]) => void;
  onSaveSpritesheetBundle?: (frameAssets: GameAsset[], animation: import('../types').Animation) => void;
  onUpdateAsset: (asset: GameAsset) => void;
  onDeleteAsset?: (assetId: string) => void;
  onOpenAnimationEditor: () => void;
  onOpenSpriteEditor: (assetId: string | null) => void;
  onOpenAudioLab: () => void;
  onOpenSoundtrackEditor: () => void;
  width: number;
  onToggleCollapse: () => void;
  onOpenPoseAnimationEditor?: () => void;
  projectData?: any;
  onUpdateProjectData?: (updates: any) => void;
  showToast?: (msg: string) => void;
}

const SceneHierarchy: React.FC<SceneHierarchyProps> = ({ 
    scenes, activeSceneId, onSelectScene, onAddScene, onCloneScene, onDeleteScene,
    objects, globalObjects = [], onAddObject, onAddObjectsBatch, onSaveObjectAsGlobal, onOpenGlobalObjects,
    selectedId, onSelect, onUpdateObject, 
    assets, onAddAsset, onAddAssetsBatch, onSaveSpritesheetBundle, onDeleteAsset, onOpenAnimationEditor, onOpenPoseAnimationEditor, onOpenSpriteEditor,
    width, onToggleCollapse, projectData, onUpdateProjectData, showToast
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'scene' | 'project'>('scene');
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [showAssetsSection, setShowAssetsSection] = useState(true);
  const [isRootDragOver, setIsRootDragOver] = useState(false);
  const [isAddingFolder, setIsAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [filterText, setFilterText] = useState('');
  const [isOptimizingMedia, setIsOptimizingMedia] = useState(false);
  const [pendingSpritesheet, setPendingSpritesheet] = useState<{
    fileName: string;
    dataUrl: string;
    defaultMode: 'single' | 'spritesheet';
    allowSingleChoice: boolean;
  } | null>(null);

  const normalizedFilter = filterText.trim().toLowerCase();
  const visibleObjects = normalizedFilter
    ? objects.filter(o => o.name.toLowerCase().includes(normalizedFilter))
    : objects;
  const visibleAssets = normalizedFilter
    ? assets.filter(a => a.name.toLowerCase().includes(normalizedFilter))
    : assets;

  const handleOptimizeAllMediaInProject = async () => {
    if (!projectData || !onUpdateProjectData || isOptimizingMedia) return;
    setIsOptimizingMedia(true);
    try {
      const before = measureProjectMediaStats(projectData).totalProjectBytes;
      const optimized = await compressProjectAssets(projectData, undefined, {
        preset: 'balanced',
        compressImages: true,
        compressAudio: true,
        compressVideo: true,
        compressModels3D: true,
      });
      const after = measureProjectMediaStats(optimized).totalProjectBytes;
      onUpdateProjectData(optimized);
      const savedBytes = Math.max(0, before - after);
      const savedLabel = savedBytes >= 1024 * 1024
        ? `${(savedBytes / (1024 * 1024)).toFixed(2)} MB`
        : `${(savedBytes / 1024).toFixed(1)} KB`;
      showToast?.(savedBytes > 0 ? `Medios optimizados (-${savedLabel})` : 'Todos los medios ya están optimizados');
    } catch {
      showToast?.('No se pudieron optimizar los medios');
    } finally {
      setIsOptimizingMedia(false);
    }
  };

  const toggleExpand = (id: number) => {
    setExpandedIds(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
    });
  };

  const handleSetParent = (childId: number, newParentId: number | null) => {
    const objectsById = new Map<number, GameObject>(objects.map(o => [o.id, o]));
    if (wouldCreateParentCycle(childId, newParentId, objectsById)) {
      showToast?.('No se puede emparentar un objeto con sí mismo ni con uno de sus hijos.');
      return;
    }
    const updates = reparentGameObjectUpdates(childId, newParentId, objects);
    if (!updates) return;
    onUpdateObject(childId, updates);
    if (newParentId !== null) {
      setExpandedIds(prev => {
        const next = new Set(prev);
        next.add(newParentId);
        return next;
      });
    }
  };

  if (width <= 32) {
      return (
          <div className="flex flex-col items-center py-4 gap-4 bg-[#111319] h-full">
              <button onClick={onToggleCollapse} className="text-gray-500 hover:text-white transition-colors cursor-pointer"><ChevronRight size={18} /></button>
              <div className="h-[1px] w-4 bg-white/10" />
              <button onClick={() => setActiveTab('scene')} className={`p-2 rounded-lg transition-colors cursor-pointer ${activeTab === 'scene' ? 'text-indigo-400 bg-indigo-500/15' : 'text-gray-500 hover:text-white'}`}><Layers size={17} /></button>
              <button onClick={() => setActiveTab('project')} className={`p-2 rounded-lg transition-colors cursor-pointer ${activeTab === 'project' ? 'text-indigo-400 bg-indigo-500/15' : 'text-gray-500 hover:text-white'}`}><FolderOpen size={17} /></button>
          </div>
      );
  }

  return (
    <div className="flex flex-col h-full bg-[#111319]">
      {/* Search / Filter */}
      <div className="p-2.5 border-b border-white/[0.08]">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" size={13} />
          <input 
            type="text" 
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filtrar nodos o recursos..." 
            className="w-full pl-8 pr-2.5 py-1.5 bg-[#0d0f15] border border-white/[0.08] rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 transition-colors"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex bg-[#0d0f15] border-b border-white/[0.08]">
        <button 
            type="button"
            onClick={() => setActiveTab('scene')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 text-[11px] font-semibold transition-colors border-b-2 cursor-pointer ${activeTab === 'scene' ? 'border-indigo-500 text-white bg-[#111319]' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
        >
            <Layers size={13} />
            Escena
        </button>
        <button 
            type="button"
            onClick={() => setActiveTab('project')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 text-[11px] font-semibold transition-colors border-b-2 cursor-pointer ${activeTab === 'project' ? 'border-indigo-500 text-white bg-[#111319]' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
        >
            <FolderOpen size={13} />
            Proyecto
        </button>
      </div>

      <div className="flex-grow overflow-y-auto overflow-x-hidden custom-scrollbar">
        {activeTab === 'scene' ? (
          <div className="py-2">
             <div className="px-2.5 mb-2">
                <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] uppercase font-semibold text-gray-400 tracking-wider">Escenas</span>
                    <button onClick={onAddScene} className="p-1 hover:bg-emerald-500/20 border border-transparent hover:border-emerald-500/40 rounded-lg text-gray-400 hover:text-white transition-all flex items-center justify-center cursor-pointer" title="Añadir Escena"><Plus size={14} /></button>
                </div>
                <div className="space-y-0.5 bg-[#0d0f15] p-1.5 rounded-xl border border-white/[0.07] max-h-36 overflow-y-auto custom-scrollbar">
                    {scenes.map(s => (
                        <div 
                            key={s.id} 
                            onClick={() => onSelectScene(s.id)}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer group transition-all ${activeSceneId === s.id ? 'bg-indigo-600/25 text-white font-semibold ring-1 ring-indigo-500/45' : 'text-gray-400 hover:bg-white/[0.05] hover:text-gray-200'}`}
                        >
                            <span className="truncate max-w-[140px]">{s.name}</span>
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (onCloneScene) onCloneScene(s.id);
                                    }}
                                    className="p-0.5 hover:bg-white/20 rounded text-gray-300 hover:text-white transition-all"
                                    title="Clonar Escena"
                                >
                                    <Copy size={11} />
                                </button>
                                <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (onDeleteScene) onDeleteScene(s.id);
                                    }}
                                    className="p-0.5 hover:bg-rose-600/30 rounded text-rose-400 hover:text-rose-200 transition-all"
                                    title="Eliminar Escena"
                                >
                                    <Trash2 size={11} />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
             </div>

             {/* Atajos de Creación */}
             <div className="px-2.5 mt-4">
                 <span className="text-[10px] uppercase font-semibold text-indigo-400 tracking-wider block mb-1.5">Atajos de Creación</span>
                 <div className="grid grid-cols-2 gap-1 bg-[#0d0f15] p-1.5 rounded-xl border border-white/[0.07]">
                     <button 
                         onClick={() => onAddObject({
                             name: 'Jugador 2D',
                             width: 35,
                             height: 50,
                             color: '#6366f1',
                             zIndex: 10,
                             behaviors: [
                                 { name: 'PlatformerCharacter', properties: { speed: 175, jumpForce: 380, gravity: 600 } },
                                 { name: 'FollowCamera', properties: {} },
                                 { name: 'Health', properties: { hp: 100, maxHp: 100 } }
                             ],
                             stats: { hp: 100, maxHp: 100, attack: 10 }
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-indigo-600/30 border border-[#333333] hover:border-indigo-500 rounded p-1 transition-all text-left"
                         title="Añadir Jugador de Plataformas 2D con salud y cámara"
                     >
                         👾 Jugador 2D
                     </button>
                     <button 
                         onClick={() => onAddObject({
                             name: 'Jugador TopDown',
                             width: 32,
                             height: 32,
                             color: '#38bdf8',
                             zIndex: 10,
                             behaviors: [
                                 { name: 'TopDownRPGMovement', properties: { speed: 140 } },
                                 { name: 'FollowCamera', properties: {} },
                                 { name: 'Health', properties: { hp: 100, maxHp: 100 } }
                             ],
                             stats: { hp: 100, maxHp: 100, attack: 10 }
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-sky-600/30 border border-[#333333] hover:border-sky-500 rounded p-1 transition-all text-left"
                         title="Añadir Jugador con movimiento RPG de 4 direcciones, salud y cámara"
                     >
                         🏃‍♂️ Jugador RPG
                     </button>
                     <button 
                         onClick={() => onAddObject({
                             name: 'Moneda',
                             width: 18,
                             height: 18,
                             color: '#eab308',
                             zIndex: 4,
                             isTouchable: true,
                             scripts: [
                                 {
                                     id: `coin_col_${Date.now()}`,
                                     trigger: 'OnCollisionWith',
                                     params: { targetObjectName: 'Jugador 2D' },
                                     actions: [
                                         { object: 'System', action: 'AddToVariable', params: { variable: 'score', value: 10 } },
                                         { object: 'Self', action: 'Destroy', params: {} }
                                     ]
                                 }
                             ]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-yellow-600/30 border border-[#333333] hover:border-yellow-500 rounded p-1 transition-all text-left"
                         title="Añadir Moneda coleccionable que suma +10 score y se destruye"
                     >
                         🪙 Moneda (+10)
                     </button>
                     <button 
                         onClick={() => onAddObject({
                             name: 'Enemigo Plataformas',
                             width: 32,
                             height: 32,
                             color: '#ef4444',
                             zIndex: 5,
                             behaviors: [
                                 { name: 'Patrol', properties: { speed: 60, range: 120 } },
                                 { name: 'Physics', properties: { gravity: 600 } }
                             ],
                             scripts: [
                                 {
                                     id: `en_plat_hit_${Date.now()}`,
                                     trigger: 'OnCollisionWith',
                                     params: { targetObjectName: 'Jugador 2D' },
                                     actions: [
                                         { object: 'Jugador 2D', action: 'ModifyStat', params: { stat: 'hp', operation: 'subtract', value: 20 } },
                                         { object: 'Jugador 2D', action: 'Knockback', params: { force: 280, fromObjectName: 'Self' } }
                                     ]
                                 }
                             ]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-red-600/30 border border-[#333333] hover:border-red-500 rounded p-1 transition-all text-left"
                         title="Añadir Enemigo de plataformas"
                     >
                         👹 Enemigo Plat
                     </button>
                     <button 
                         onClick={() => onAddObject({
                             name: 'Enemigo TopDown',
                             width: 32,
                             height: 32,
                             color: '#dc2626',
                             zIndex: 5,
                             behaviors: [
                                 { name: 'Patrol', properties: { speed: 50, range: 100 } }
                             ],
                             scripts: [
                                 {
                                     id: `en_td_hit_${Date.now()}`,
                                     trigger: 'OnCollisionWith',
                                     params: { targetObjectName: 'Jugador TopDown' },
                                     actions: [
                                         { object: 'Jugador TopDown', action: 'ModifyStat', params: { stat: 'hp', operation: 'subtract', value: 15 } },
                                         { object: 'Jugador TopDown', action: 'Knockback', params: { force: 240, fromObjectName: 'Self' } }
                                     ]
                                 }
                             ]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-red-700/30 border border-[#333333] hover:border-red-600 rounded p-1 transition-all text-left"
                         title="Añadir Enemigo patrullero RPG"
                     >
                         💀 Enemigo RPG
                     </button>
                     <button 
                         onClick={() => onAddObject({
                             name: 'Boton Salto',
                             width: 60,
                             height: 40,
                             x: 50,
                             y: 200,
                             color: 'rgba(99, 102, 241, 0.4)',
                             zIndex: 100,
                             isUI: true,
                             text: 'SALTO',
                             controlAction: 'jump'
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-indigo-600/30 border border-[#333333] hover:border-indigo-500 rounded p-1 transition-all text-left"
                         title="Añadir Botón táctil en pantalla mapeado a la acción Salto"
                     >
                         ⬆️ Botón Salto
                     </button>
                     <button 
                         onClick={() => onAddObject({
                             name: 'Boton Correr',
                             width: 60,
                             height: 40,
                             x: 120,
                             y: 200,
                             color: 'rgba(234, 179, 8, 0.4)',
                             zIndex: 100,
                             isUI: true,
                             text: 'RUN',
                             controlAction: 'run'
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-yellow-600/30 border border-[#333333] hover:border-yellow-500 rounded p-1 transition-all text-left"
                         title="Añadir Botón táctil en pantalla mapeado a la acción Correr (doble velocidad)"
                     >
                         ⚡ Botón Correr
                      </button>
                      <button 
                          onClick={() => onAddObject({
                              name: 'Tienda Skins',
                              width: 80,
                              height: 30,
                              x: 20,
                              y: 80,
                              color: 'rgba(34, 197, 94, 0.8)',
                              zIndex: 100,
                              isUI: true,
                              text: 'TIENDA',
                              scripts: [
                                  {
                                      id: `shop_btn_${Date.now()}`,
                                      trigger: 'OnClick',
                                      actions: [
                                          { object: 'System', action: 'AddToVariable', params: { variable: 'coins', value: 100 } }
                                      ]
                                  }
                              ]
                          })}
                          className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-green-600/30 border border-[#333333] hover:border-green-500 rounded p-1 transition-all text-left"
                          title="Añadir Botón para skins y monedas"
                      >
                          🛒 Tienda/Skins
                      </button>
                      <button 
                          onClick={() => onAddObject({
                              name: 'Barra de Salud',
                              width: 155,
                              height: 38,
                              x: 20,
                              y: 20,
                              color: 'rgba(15, 23, 42, 0.85)',
                              zIndex: 100,
                              isUI: true,
                              isHealthBar: true,
                              healthBarTarget: 'Jugador TopDown'
                          })}
                          className="flex items-center gap-1 justify-start text-[9px] text-gray-300 hover:text-white bg-[#222222] hover:bg-emerald-600/30 border border-[#333333] hover:border-emerald-500 rounded p-1 transition-all text-left"
                          title="Añadir Barra de Salud en pantalla vinculada al jugador"
                      >
                          ❤️ Barra Salud
                     </button>
                 </div>
             </div>

             {/* Atajos 3D */}
             <div className="px-2 mt-3">
                 <span className="text-[10px] uppercase font-bold text-emerald-400 tracking-widest block mb-1.5">Atajos 3D</span>
                 <div className="grid grid-cols-2 gap-1 bg-emerald-950/20 p-1.5 rounded border border-emerald-800/30">
                     <button
                         onClick={() => onAddObject({
                             name: 'Jugador 3D',
                             width: 45,
                             height: 45,
                             color: '#38bdf8',
                             shape3D: 'character',
                             position3D: { x: 0, y: 0, z: 0 },
                             scale3D: { x: 0.9, y: 1.8, z: 0.9 },
                             zIndex: 10,
                             behaviors: [
                                 { name: 'Player3D', properties: { speed: 7, jumpForce: 9, gravity: 20, moveInCameraDirection: true } },
                                 { name: 'FollowCamera3D', properties: { mode: 'thirdPerson', offsetX: 0, offsetY: 5, offsetZ: 9, smoothness: 0.14 } },
                                 { name: 'Health', properties: { hp: 100, maxHp: 100 } }
                             ],
                             stats: { hp: 100, maxHp: 100, attack: 15 }
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-200 hover:text-white bg-[#222222] hover:bg-emerald-600/30 border border-[#333333] hover:border-emerald-500 rounded p-1 transition-all text-left"
                     >
                         🧍 Jugador 3D
                     </button>
                     <button
                         onClick={() => onAddObject({
                             name: 'Suelo 3D',
                             width: 400,
                             height: 400,
                             color: '#1e293b',
                             shape3D: 'plane',
                             position3D: { x: 0, y: -0.5, z: 0 },
                             scale3D: { x: 24, y: 0.5, z: 24 },
                             zIndex: 1,
                             behaviors: [{ name: 'Solid3D', properties: {} }]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-200 hover:text-white bg-[#222222] hover:bg-emerald-600/30 border border-[#333333] hover:border-emerald-500 rounded p-1 transition-all text-left"
                     >
                         ⬛ Suelo 3D
                     </button>
                     <button
                         onClick={() => onAddObject({
                             name: 'Cubo 3D',
                             width: 50,
                             height: 50,
                             color: '#f59e0b',
                             shape3D: 'box',
                             position3D: { x: 3, y: 0, z: 0 },
                             scale3D: { x: 1.5, y: 1.5, z: 1.5 },
                             behaviors: [{ name: 'Solid3D', properties: {} }]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-200 hover:text-white bg-[#222222] hover:bg-amber-600/30 border border-[#333333] hover:border-amber-500 rounded p-1 transition-all text-left"
                     >
                         📦 Cubo 3D
                     </button>
                     <button
                         onClick={() => onAddObject({
                             name: 'Moneda 3D',
                             width: 30,
                             height: 30,
                             color: '#facc15',
                             shape3D: 'coin',
                             position3D: { x: -3, y: 0.3, z: -2 },
                             scale3D: { x: 0.8, y: 0.8, z: 0.8 },
                             emissive3D: '#ca8a04',
                             emissiveIntensity3D: 0.35,
                             behaviors: [{ name: 'Rotate3D', properties: { axis: 'y', rotationSpeed: 120 } }],
                             scripts: [
                                 {
                                     id: `coin3d_${createUniqueId()}`,
                                     trigger: 'OnCollisionWith',
                                     params: { targetObjectName: 'Jugador 3D' },
                                     actions: [
                                         { object: 'System', action: 'AddToVariable', params: { variable: 'score', value: 10 } },
                                         { object: 'Self', action: 'Destroy', params: {} }
                                     ]
                                 }
                             ]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-200 hover:text-white bg-[#222222] hover:bg-yellow-600/30 border border-[#333333] hover:border-yellow-500 rounded p-1 transition-all text-left"
                     >
                         🪙 Moneda 3D
                     </button>
                     <button
                         onClick={() => onAddObject({
                             name: 'Enemigo 3D',
                             width: 45,
                             height: 45,
                             color: '#ef4444',
                             shape3D: 'capsule',
                             position3D: { x: 5, y: 0, z: -5 },
                             scale3D: { x: 1, y: 1.6, z: 1 },
                             behaviors: [{ name: 'Patrol3D', properties: { axis: 'x', speed: 3, range: 6 } }]
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-200 hover:text-white bg-[#222222] hover:bg-red-600/30 border border-[#333333] hover:border-red-500 rounded p-1 transition-all text-left"
                     >
                         😈 Enemigo 3D
                     </button>
                     <button
                         onClick={() => onAddObject({
                             name: 'Luz 3D',
                             width: 30,
                             height: 30,
                             color: '#fef08a',
                             shape3D: 'light',
                             position3D: { x: 0, y: 4, z: 0 },
                             scale3D: { x: 0.6, y: 0.6, z: 0.6 },
                             lightIntensity3D: 2,
                             lightDistance3D: 18
                         })}
                         className="flex items-center gap-1 justify-start text-[9px] text-gray-200 hover:text-white bg-[#222222] hover:bg-yellow-500/30 border border-[#333333] hover:border-yellow-400 rounded p-1 transition-all text-left"
                     >
                         💡 Luz 3D
                     </button>
                 </div>
             </div>

             <div className="mt-4">
                <div className="px-3 mb-1 flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold text-gray-500 tracking-widest">Nodos</span>
                    <button onClick={() => onAddObject()} className="p-1 hover:bg-white/5 rounded text-gray-400 hover:text-white"><Plus size={14} /></button>
                </div>
                <div 
                    data-testid="hierarchy-root-dropzone"
                    onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('application/game-object-id')) {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (!isRootDragOver) setIsRootDragOver(true);
                        }
                    }}
                    onDragLeave={() => setIsRootDragOver(false)}
                    onDrop={(e) => {
                        setIsRootDragOver(false);
                        e.preventDefault();
                        const childId = Number(e.dataTransfer.getData('application/game-object-id'));
                        if (childId && !Number.isNaN(childId)) handleSetParent(childId, null);
                    }}
                    className={`min-h-[100px] rounded transition-colors ${isRootDragOver ? 'bg-indigo-950/30 ring-1 ring-inset ring-indigo-500/60' : ''}`}
                >
                    <ObjectTree 
                        objects={visibleObjects}
                        parentId={null}
                        selectedId={selectedId}
                        onSelect={onSelect}
                        onSetParent={handleSetParent}
                        onSaveObjectAsGlobal={onSaveObjectAsGlobal}
                        onUpdateObject={onUpdateObject}
                        level={0}
                        expandedIds={expandedIds}
                        onToggleExpand={toggleExpand}
                    />
                    {isRootDragOver && (
                        <div className="text-[9px] text-indigo-300 text-center py-1 font-bold uppercase tracking-wider">
                            Soltar aquí = Nivel raíz (desvincular padre)
                        </div>
                    )}
                </div>
             </div>
          </div>
        ) : (
          <div className="p-2 space-y-4">
             <div>
                <div className="flex justify-between items-center mb-2 px-1 gap-1">
                    <span className="text-[10px] uppercase font-bold text-amber-400 tracking-widest flex items-center gap-1">
                        <Globe size={11} /> Globales ({globalObjects.length})
                    </span>
                    <div className="flex items-center gap-1">
                        {selectedId && onSaveObjectAsGlobal && (
                            <button
                                type="button"
                                onClick={() => {
                                    const sel = objects.find(o => o.id === selectedId);
                                    if (sel) onSaveObjectAsGlobal(sel);
                                }}
                                className="px-1.5 py-0.5 rounded bg-amber-600/20 hover:bg-amber-600/40 text-amber-300 text-[9px] font-bold uppercase border border-amber-500/30"
                                title="Añadir el objeto seleccionado como Objeto Global idéntico"
                            >
                                + Sel.
                            </button>
                        )}
                        {onOpenGlobalObjects && (
                            <button
                                type="button"
                                data-testid="hierarchy-open-globals-btn"
                                onClick={onOpenGlobalObjects}
                                className="px-1.5 py-0.5 rounded bg-[#2a2a2a] hover:bg-[#353535] text-gray-200 text-[9px] font-bold uppercase border border-[#404040]"
                                title="Abrir Ventana de Objetos Globales"
                            >
                                Ventana
                            </button>
                        )}
                    </div>
                </div>
                <div 
                    className="space-y-1 mb-4 min-h-[48px] p-1 border border-dashed border-[#333] rounded"
                    onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
                    onDrop={e => {
                        e.preventDefault();
                        const objIdStr = e.dataTransfer.getData('application/game-object-id');
                        if (objIdStr) {
                            const objId = Number(objIdStr);
                            const obj = objects.find(o => o.id === objId);
                            if (obj) {
                                if (onSaveObjectAsGlobal) {
                                    onSaveObjectAsGlobal(obj);
                                } else if (projectData && onUpdateProjectData) {
                                    const template = buildGlobalObjectTemplate(obj, objects);
                                    const list = projectData.globalObjects || [];
                                    const exists = list.some((g: GameObject) => g.name === template.name);
                                    onUpdateProjectData({
                                        globalObjects: exists
                                            ? list.map((g: GameObject) => (g.name === template.name ? template : g))
                                            : [...list, template],
                                    });
                                }
                            }
                        }
                    }}
                >
                    {globalObjects.length === 0 && (
                        <div className="text-[9px] text-gray-500 text-center py-2">Arrastra un objeto aquí para guardarlo idéntico</div>
                    )}
                    {globalObjects.map(gObj => (
                        <div 
                            key={gObj.id}
                            draggable
                            onDragStart={(e) => {
                                e.dataTransfer.setData('application/game-object-template', JSON.stringify(gObj));
                            }}
                            className="flex items-center justify-between p-1.5 bg-[#1a1a1f] hover:bg-[#25252d] border border-[#2c2c35] rounded cursor-grab group gap-1"
                        >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {gObj.imageUrl ? (
                                    <img src={gObj.imageUrl} className="w-4 h-4 object-contain rounded-sm shrink-0" alt="" />
                                ) : (
                                    <span
                                        className="w-3.5 h-3.5 rounded-sm border border-white/20 shrink-0"
                                        style={{ backgroundColor: gObj.color && gObj.color !== 'transparent' ? gObj.color : '#6366f1' }}
                                    />
                                )}
                                <span className="text-[10px] text-gray-200 truncate">{gObj.name}</span>
                                {(gObj.modelUrl || gObj.shape3D) && (
                                    <span className="text-[8px] px-1 rounded bg-emerald-600/30 text-emerald-300 font-mono shrink-0">3D</span>
                                )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const spawned = instantiateGlobalObject(gObj);
                                        if (onAddObjectsBatch) {
                                            onAddObjectsBatch(spawned.allObjects);
                                        } else if (spawned.root) {
                                            onAddObject(spawned.root);
                                        }
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 hover:text-white text-[9px] font-bold"
                                    title="Insertar en escena"
                                >
                                    +
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => {
                                        onUpdateProjectData?.({ globalObjects: (projectData?.globalObjects || []).filter((o: GameObject) => o.id !== gObj.id) });
                                    }}
                                    className="text-gray-500 hover:text-red-400 opacity-70 group-hover:opacity-100 p-0.5"
                                    title="Eliminar global"
                                >
                                    <Trash2 size={10} />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="flex justify-between items-center mb-2 px-1 border-t border-white/[0.08] pt-3 mt-2">
                    <div className="flex items-center gap-1.5 cursor-pointer" onClick={() => setShowAssetsSection(!showAssetsSection)}>
                      <span className="text-[10px] uppercase font-semibold text-gray-400 tracking-wider block">Recursos</span>
                      <span className="text-[10px] text-gray-400 font-mono tabular-nums">({visibleAssets.length})</span>
                    </div>
                    <div className="flex items-center gap-1">
                        <button 
                            type="button"
                            onClick={() => setShowAssetsSection(!showAssetsSection)}
                            className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-[#171a23] hover:bg-[#1e222d] border border-white/[0.08] text-gray-300 transition-colors cursor-pointer"
                        >
                            {showAssetsSection ? 'Ocultar' : 'Mostrar'}
                        </button>
                        <button 
                            type="button"
                            onClick={() => setIsAddingFolder(prev => !prev)}
                            className="p-1 hover:bg-white/[0.06] rounded-md text-gray-400 hover:text-white cursor-pointer"
                            title="Nueva Carpeta"
                        >
                            <Plus size={14} />
                        </button>
                    </div>
                </div>

                {isAddingFolder && (
                    <div className="flex items-center gap-1 mb-2 px-1">
                        <input
                            type="text"
                            value={newFolderName}
                            onChange={e => setNewFolderName(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter' && newFolderName.trim() && onUpdateProjectData && projectData) {
                                    const newFolder = { id: 'folder_' + Date.now(), name: newFolderName.trim() };
                                    onUpdateProjectData({ assetFolders: [...(projectData.assetFolders || []), newFolder] });
                                    setNewFolderName('');
                                    setIsAddingFolder(false);
                                }
                                if (e.key === 'Escape') {
                                    setIsAddingFolder(false);
                                    setNewFolderName('');
                                }
                            }}
                            placeholder="Nombre carpeta..."
                            autoFocus
                            className="flex-1 bg-[#0d0f15] border border-indigo-500 rounded-lg px-2 py-1 text-[11px] text-white outline-none"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                if (newFolderName.trim() && onUpdateProjectData && projectData) {
                                    const newFolder = { id: 'folder_' + Date.now(), name: newFolderName.trim() };
                                    onUpdateProjectData({ assetFolders: [...(projectData.assetFolders || []), newFolder] });
                                    setNewFolderName('');
                                    setIsAddingFolder(false);
                                }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-semibold cursor-pointer"
                        >
                            OK
                        </button>
                    </div>
                )}

                {showAssetsSection && (
                  <>
                    <div className="space-y-2 mb-2">
                        {(projectData?.assetFolders || []).map((folder: any) => (
                            <div 
                                key={folder.id} 
                                className="bg-[#171a23] border border-white/[0.08] rounded-xl p-1.5"
                                onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                                onDrop={e => {
                                    e.preventDefault();
                                    const assetId = e.dataTransfer.getData('application/game-asset-id');
                                    if (assetId && onUpdateProjectData && projectData) {
                                        onUpdateProjectData({
                                            assets: projectData.assets.map(a => a.id === assetId ? { ...a, folderId: folder.id } : a)
                                        });
                                    }
                                }}
                            >
                                <div className="text-[10px] font-semibold text-gray-300 p-1 flex justify-between items-center">
                                    <span>📁 {folder.name}</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onUpdateProjectData?.({
                                                assetFolders: projectData.assetFolders.filter((f: any) => f.id !== folder.id),
                                                assets: projectData.assets.map((a: GameAsset) => a.folderId === folder.id ? { ...a, folderId: null } : a)
                                            });
                                        }}
                                        className="text-red-400 hover:text-red-300"
                                        title="Quitar carpeta"
                                    >
                                        <Trash2 size={10} />
                                    </button>
                                </div>
                                <div className="grid grid-cols-4 gap-1 mt-1">
                                    {visibleAssets.filter(a => a.folderId === folder.id).map(asset => (
                                        <div 
                                            key={asset.id} 
                                            draggable
                                            onDragStart={(e) => {
                                                e.dataTransfer.setData('application/game-asset', JSON.stringify(asset));
                                                e.dataTransfer.setData('application/game-asset-id', asset.id);
                                            }}
                                            className="relative group bg-[#111319] border border-white/[0.08] hover:border-indigo-500/60 rounded-lg p-1 flex flex-col items-center gap-0.5 cursor-grab transition-all"
                                            title={asset.name}
                                        >
                                            {onDeleteAsset && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        e.preventDefault();
                                                        onDeleteAsset(asset.id);
                                                    }}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600/90 hover:bg-red-500 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow z-10"
                                                    title={`Eliminar ${asset.name}`}
                                                >
                                                    <Trash2 size={9} />
                                                </button>
                                            )}
                                            {asset.type === 'image' && (
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  e.preventDefault();
                                                  setPendingSpritesheet({
                                                    fileName: asset.name,
                                                    dataUrl: asset.url,
                                                    defaultMode: 'spritesheet',
                                                    allowSingleChoice: false,
                                                  });
                                                }}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-cyan-600/90 hover:bg-cyan-500 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow z-10"
                                                title={`Cortar ${asset.name} como Spritesheet`}
                                              >
                                                <Scissors size={9} />
                                              </button>
                                            )}
                                            {asset.type === 'image' && <img src={asset.url} className="w-6 h-6 object-contain pointer-events-none" />}
                                            {asset.type === 'video' && <Video size={14} className="text-blue-400" />}
                                            {asset.type === 'audio' && <Music size={14} className="text-teal-400" />}
                                            {asset.type === '3d-model' && <Box size={14} className="text-emerald-400" />}
                                            <span className="text-[8px] truncate w-full text-center text-gray-400">{asset.name}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div 
                        className="grid grid-cols-4 gap-1 min-h-[34px] p-1.5 rounded-xl bg-[#0d0f15] border border-dashed border-white/[0.1]"
                        onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                        onDrop={e => {
                            e.preventDefault();
                            const assetId = e.dataTransfer.getData('application/game-asset-id');
                            if (assetId && onUpdateProjectData && projectData) {
                                onUpdateProjectData({
                                    assets: projectData.assets.map(a => a.id === assetId ? { ...a, folderId: null } : a)
                                });
                            }
                        }}
                    >
                        {visibleAssets.filter(a => !a.folderId).map(asset => (
                            <div 
                                key={asset.id} 
                                draggable
                                onDragStart={(e) => {
                                    e.dataTransfer.setData('application/game-asset', JSON.stringify(asset));
                                    e.dataTransfer.setData('application/game-asset-id', asset.id);
                                }}
                                className="relative group bg-[#171a23] border border-white/[0.08] hover:border-indigo-500/60 rounded-lg p-1 flex flex-col items-center gap-0.5 cursor-grab transition-all"
                                title={asset.name}
                            >
                                {onDeleteAsset && (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            onDeleteAsset(asset.id);
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600/90 hover:bg-red-500 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow z-10"
                                        title={`Eliminar ${asset.name}`}
                                    >
                                        <Trash2 size={9} />
                                    </button>
                                )}
                                {asset.type === 'image' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      e.preventDefault();
                                      setPendingSpritesheet({
                                        fileName: asset.name,
                                        dataUrl: asset.url,
                                        defaultMode: 'spritesheet',
                                        allowSingleChoice: false,
                                      });
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-cyan-600/90 hover:bg-cyan-500 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow z-10"
                                    title={`Cortar ${asset.name} como Spritesheet`}
                                  >
                                    <Scissors size={9} />
                                  </button>
                                )}
                                {asset.type === 'image' && <img src={asset.url} className="w-6 h-6 object-contain pointer-events-none" />}
                                {asset.type === 'video' && <Video size={14} className="text-blue-400" />}
                                {asset.type === 'audio' && <Music size={14} className="text-teal-400" />}
                                {asset.type === '3d-model' && <Box size={14} className="text-emerald-400" />}
                                <span className="text-[8px] truncate w-full text-center text-gray-400">{asset.name}</span>
                            </div>
                        ))}
                        {visibleAssets.length === 0 && (
                            <div className="col-span-4 text-[10px] text-gray-500 text-center py-2">No hay recursos</div>
                        )}
                    </div>
                  </>
                )}
                <div className="mt-2 flex gap-1.5">
                    <button 
                      type="button"
                      onClick={() => onOpenSpriteEditor(null)}
                      className="flex-1 py-1.5 border border-white/[0.09] hover:border-indigo-500/50 rounded-lg text-[10px] font-semibold text-gray-300 hover:text-white text-center transition-colors bg-[#171a23] cursor-pointer"
                    >
                      Dibujar
                    </button>
                    <label className="flex-1 py-1.5 border border-white/[0.09] hover:border-indigo-500/50 rounded-lg text-[10px] font-semibold text-gray-300 hover:text-white text-center cursor-pointer transition-colors bg-[#171a23]">
                      Subir
                      <input 
                          type="file" 
                          accept="image/*,audio/*,video/*,.glb,.gltf"
                          className="hidden" 
                          onChange={(e) => {
                              const inputEl = e.currentTarget;
                              const file = inputEl.files?.[0];
                              inputEl.value = '';
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = async (fileEvent) => {
                                  let url = fileEvent.target?.result as string;
                                  let fileType: 'image' | 'audio' | 'video' | '3d-model' = 'image';
                                  if (file.type.startsWith('audio/')) {
                                      fileType = 'audio';
                                  } else if (file.type.startsWith('video/')) {
                                      fileType = 'video';
                                  } else if (file.name.toLowerCase().endsWith('.glb') || file.name.toLowerCase().endsWith('.gltf')) {
                                      fileType = '3d-model';
                                  }
                                  if (url) {
                                      if (fileType === 'image') {
                                          setPendingSpritesheet({
                                              fileName: file.name,
                                              dataUrl: url,
                                              defaultMode: 'single',
                                              allowSingleChoice: true,
                                          });
                                          return;
                                      }
                                      try {
                                          if (fileType === 'audio') {
                                              url = await compressAudioBase64(url);
                                          } else if (fileType === 'video') {
                                              url = await compressVideoBase64(url);
                                          } else if (fileType === '3d-model') {
                                              url = await compressModel3DBase64(url);
                                          }
                                      } catch (err) {
                                          console.error('Upload asset compression failed:', err);
                                      }
                                      onAddAsset({
                                          id: `asset_${Date.now()}`,
                                          name: file.name,
                                          type: fileType,
                                          url: url
                                      });
                                  }
                              };
                              reader.readAsDataURL(file);
                          }}
                      />
                    </label>
                </div>

                {assets.length > 0 && onUpdateProjectData && (
                  <button
                    type="button"
                    onClick={handleOptimizeAllMediaInProject}
                    disabled={isOptimizingMedia}
                    className="mt-1.5 w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-50 border border-indigo-500/30 text-indigo-300 text-[10px] font-semibold transition-colors cursor-pointer"
                    title="Comprime todos los audios, videos, imágenes y modelos 3D del proyecto para exportar más rápido"
                  >
                    <Sparkles size={12} />
                    <span>{isOptimizingMedia ? 'Optimizando medios y 3D...' : 'Optimizar Audios, Videos, Imágenes y 3D'}</span>
                  </button>
                )}
             </div>

             <div className="space-y-1">
                <span className="text-[10px] uppercase font-semibold text-gray-500 tracking-wider block mb-1.5 px-1">Editores</span>
                {[
                    { label: 'Animaciones', icon: <Cpu size={14} />, action: onOpenAnimationEditor },
                    { label: 'Poses y Formas 3D', icon: <Box size={14} className="text-pink-400" />, action: onOpenPoseAnimationEditor },
                    { label: 'Sprite Editor', icon: <ImageIcon size={14} />, action: () => onOpenSpriteEditor(null) },
                ].map((item, i) => (
                    <button 
                        key={i}
                        type="button"
                        onClick={item.action}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-white/[0.06] rounded-lg text-xs text-gray-300 hover:text-white transition-colors cursor-pointer"
                    >
                        {item.icon}
                        {item.label}
                    </button>
                ))}
             </div>
          </div>
        )}
      </div>

      <div className="p-2 border-t border-white/[0.08] flex items-center justify-between">
         <button type="button" onClick={onToggleCollapse} className="p-1 hover:bg-white/[0.06] rounded-lg text-gray-500 hover:text-white cursor-pointer"><ChevronRight className="rotate-180" size={14} /></button>
         <span className="text-[10px] font-medium text-gray-500">Return Game Engine</span>
      </div>
      {pendingSpritesheet && (
        <SpritesheetModal
          isOpen={true}
          fileName={pendingSpritesheet.fileName}
          imageDataUrl={pendingSpritesheet.dataUrl}
          defaultMode={pendingSpritesheet.defaultMode}
          allowSingleChoice={pendingSpritesheet.allowSingleChoice}
          onCancel={() => setPendingSpritesheet(null)}
          onConfirm={(result: SpritesheetSliceResult) => {
            if (result.mode === 'single' && result.singleAsset) {
              onAddAsset(result.singleAsset);
              showToast?.(`Imagen "${result.singleAsset.name}" añadida`);
            } else if (result.mode === 'spritesheet' && result.frameAssets && result.animation) {
              if (onSaveSpritesheetBundle) {
                onSaveSpritesheetBundle(result.frameAssets, result.animation);
              } else {
                if (onAddAssetsBatch) onAddAssetsBatch(result.frameAssets);
                else result.frameAssets.forEach(a => onAddAsset(a));
                if (onUpdateProjectData && projectData) {
                  onUpdateProjectData({
                    animations: [...(projectData.animations || []), result.animation],
                  });
                }
              }
              showToast?.(`Spritesheet "${result.animation.name}" (${result.frameAssets.length} cuadros) creado`);
            }
            setPendingSpritesheet(null);
          }}
        />
      )}
    </div>
  );
};

export default SceneHierarchy;
