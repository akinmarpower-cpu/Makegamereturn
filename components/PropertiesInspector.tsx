import React, { useState } from 'react';
import type { GameObject, GameAsset, Scene, ProjectData, Variable, Shape3D, TeamConfig, TeamRole, Animation, UILayerConfig } from '../types';
import { 
  Box, 
  Settings, 
  Cpu, 
  Image as ImageIcon, 
  Shield, 
  ChevronRight, 
  ChevronDown, 
  Trash2, 
  Copy, 
  Grid,
  Save,
  Lock,
  Plus,
  Eye,
  EyeOff,
  ArrowLeft,
  Upload,
  FileImage,
  Zap,
  Database,
  Video,
  Film,
  Camera,
  Globe,
  Users,
  Target,
  Sparkles,
  Maximize2,
  Layers
} from 'lucide-react';
import { useLanguage } from '../LanguageContext';
import { availableBehaviors } from '../behaviors/definitions';
import { compressImageBase64, compressVideoBase64, compressModel3DBase64 } from '../services/exportService';
import SpritesheetModal, { type SpritesheetSliceResult } from './SpritesheetModal';
import {
  createUniqueId,
  getObject3DDimensions,
  getObject3DPosition,
  getObject3DRotation,
  inferShape3D,
} from '../utils/threeObjectBuilder';
import {
  buildGlobalObjectTemplate,
  reparentGameObjectUpdates,
  wouldCreateParentCycle,
} from '../utils/objectHierarchy';

const SHAPE_3D_LABELS: { value: Shape3D; label: string }[] = [
  { value: 'box', label: 'Cubo (Box)' },
  { value: 'sphere', label: 'Esfera' },
  { value: 'cylinder', label: 'Cilindro' },
  { value: 'cone', label: 'Cono' },
  { value: 'capsule', label: 'Cápsula' },
  { value: 'plane', label: 'Plano / Suelo' },
  { value: 'torus', label: 'Aro / Toro' },
  { value: 'ramp', label: 'Rampa 3D' },
  { value: 'character', label: 'Personaje 3D' },
  { value: 'coin', label: 'Moneda 3D' },
  { value: 'light', label: 'Luz Puntual 3D' },
  { value: 'tree', label: 'Árbol 3D' },
  { value: 'rock', label: 'Roca 3D' },
];

const DEFAULT_INSPECTOR_TEAMS: TeamConfig[] = [
  { id: 'jugador', name: 'Jugador', role: 'player', color: '#22d3ee', invincible: false, contactDamage: 0, destroyOnEnemyHit: false, friendlyFire: false },
  { id: 'enemigo', name: 'Enemigo', role: 'enemy', color: '#ef4444', invincible: false, contactDamage: 10, destroyOnEnemyHit: false, friendlyFire: false },
  { id: 'invencible', name: 'Invencible', role: 'invincible', color: '#facc15', invincible: true, contactDamage: 0, destroyOnEnemyHit: true, friendlyFire: false },
  { id: 'aliado', name: 'Aliado', role: 'ally', color: '#10b981', invincible: false, contactDamage: 0, destroyOnEnemyHit: false, friendlyFire: false },
  { id: 'neutral', name: 'Neutral', role: 'neutral', color: '#94a3b8', invincible: false, contactDamage: 0, destroyOnEnemyHit: false, friendlyFire: false },
];

const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  player: 'Controlador / Jugador',
  enemy: 'Enemigo',
  invincible: 'Invencible',
  ally: 'Aliado',
  neutral: 'Neutral',
  custom: 'Personalizado',
};

const SectionHeader: React.FC<{ 
    title: string, 
    icon: React.ReactNode, 
    isOpen: boolean, 
    onToggle: () => void,
    action?: React.ReactNode
}> = ({ title, icon, isOpen, onToggle, action }) => (
    <div className="flex flex-col">
        <div 
            onClick={onToggle}
            className="flex items-center gap-2 h-8 px-2.5 bg-[#171a23] hover:bg-[#1e222d] cursor-pointer transition-colors border-b border-white/[0.06]"
        >
            <div className="w-4 flex items-center justify-center text-gray-500">
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </div>
            <div className="w-4 flex items-center justify-center text-indigo-400">
                {icon}
            </div>
            <span className="text-[11px] font-semibold text-gray-200 flex-grow">{title}</span>
            {action && <div onClick={e => e.stopPropagation()}>{action}</div>}
        </div>
    </div>
);

const PropertyRow: React.FC<{ label: string, children: React.ReactNode }> = ({ label, children }) => (
    <div className="flex items-center min-h-[30px] border-b border-white/[0.05] last:border-0 hover:bg-white/[0.02] transition-colors">
        <span className="w-24 px-3 text-[11px] text-gray-400 truncate" title={label}>{label}</span>
        <div className="flex-grow px-1.5 tabular-nums">
            {children}
        </div>
    </div>
);

const CompactInput: React.FC<{ 
    value: string | number, 
    onChange: (val: string | number) => void, 
    type?: string,
    width?: string,
    placeholder?: string
}> = ({ value, onChange, type = 'text', width = 'w-full', placeholder }) => {
    const [draft, setDraft] = React.useState<string>(String(value ?? ''));
    const [isFocused, setIsFocused] = React.useState(false);

    React.useEffect(() => {
        if (!isFocused) {
            setDraft(String(value ?? ''));
        }
    }, [value, isFocused]);

    if (type !== 'number') {
        return (
            <input 
                type={type}
                value={value}
                onChange={e => onChange(e.target.value)}
                placeholder={placeholder}
                className={`${width} bg-[#0d0f15] border border-white/[0.08] hover:border-white/[0.16] focus:border-indigo-500 rounded-md px-2 py-1 text-[11px] text-gray-100 focus:outline-none transition-colors`}
            />
        );
    }

    return (
        <input 
            type="text"
            inputMode="decimal"
            value={isFocused ? draft : String(value ?? '')}
            onFocus={() => {
                setIsFocused(true);
                setDraft(String(value ?? ''));
            }}
            onChange={e => {
                const raw = e.target.value;
                setDraft(raw);
                const normalized = raw.replace(',', '.').trim();
                if (normalized !== '' && normalized !== '-' && normalized !== '.' && normalized !== '-.') {
                    const parsed = Number(normalized);
                    if (!isNaN(parsed) && isFinite(parsed)) {
                        onChange(parsed);
                    }
                }
            }}
            onBlur={() => {
                setIsFocused(false);
                const normalized = draft.replace(',', '.').trim();
                const parsed = Number(normalized);
                if (normalized === '' || isNaN(parsed) || !isFinite(parsed)) {
                    onChange(0);
                    setDraft('0');
                } else {
                    onChange(parsed);
                    setDraft(String(parsed));
                }
            }}
            placeholder={placeholder}
            className={`${width} bg-[#0d0f15] border border-white/[0.08] hover:border-white/[0.16] focus:border-indigo-500 rounded-md px-2 py-1 text-[11px] font-mono tabular-nums text-gray-100 focus:outline-none transition-colors`}
        />
    );
};

interface PropertiesInspectorProps {
  selectedObject: GameObject | null;
  projectData: ProjectData;
  onUpdateProjectData: (updates: Partial<ProjectData>) => void;
  onUpdateObject: (id: number, updates: Partial<GameObject>) => void;
  onDeleteObject: (id: number) => void;
  onCloneObject: (id: number) => void;
  onSaveAsGlobalObject?: (obj: GameObject) => void;
  onOpenGlobalObjects?: () => void;
  onAddAsset?: (asset: GameAsset) => void;
  onAddAssetsBatch?: (assets: GameAsset[]) => void;
  onSaveSpritesheetBundle?: (frameAssets: GameAsset[], animation: Animation) => void;
  onDeleteAsset?: (assetId: string) => void;
  width: number;
  onToggleCollapse: () => void;
}

const PropertiesInspector: React.FC<PropertiesInspectorProps> = ({ 
    selectedObject, projectData, onUpdateProjectData, onUpdateObject, onDeleteObject, onCloneObject, onSaveAsGlobalObject, onOpenGlobalObjects, onAddAsset, onAddAssetsBatch, onSaveSpritesheetBundle, onDeleteAsset, width, onToggleCollapse 
}) => {
  const { t } = useLanguage();
  const [openSections, setOpenSections] = useState<Set<string>>(new Set(['transform', 'objectTeam', 'multiplayerObject', 'properties3d', 'appearance', 'logic', 'scene', 'uiLayersScene', 'multiplayerScene', 'projectTeams', 'scene3d', 'settings', 'collision', 'tilemap', 'objectVariables', 'globalVariables', 'uiSettings']));
  const [isSelectingAsset, setIsSelectingAsset] = useState(false);
  const [selectingAssetType, setSelectingAssetType] = useState<'image' | 'video' | 'audio' | '3d-model'>('image');
  const [pendingInspectorSheet, setPendingInspectorSheet] = useState<{ fileName: string; dataUrl: string } | null>(null);
  const [newUiLayerName, setNewUiLayerName] = useState('');
  const [quickObjUiLayerName, setQuickObjUiLayerName] = useState('');
  const [isAddingBehavior, setIsAddingBehavior] = useState(false);
  const [expandedBehaviors, setExpandedBehaviors] = useState<Set<string>>(new Set());
  const [showQuickCreateTeam, setShowQuickCreateTeam] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamRole, setNewTeamRole] = useState<TeamRole>('custom');
  const [newTeamColor, setNewTeamColor] = useState('#f59e0b');
  const [newTeamInvincible, setNewTeamInvincible] = useState(false);
  const [newTeamContactDamage, setNewTeamContactDamage] = useState(0);
  const [newTeamDestroyEnemy, setNewTeamDestroyEnemy] = useState(false);

  const getBehaviorKey = (name: string): string => {
    switch (name) {
        case 'PlatformerCharacter': return 'platformer';
        case 'Physics': return 'physics';
        case 'Solid': return 'solid';
        case 'TopDownRPGMovement': return 'topdown';
        case 'Patrol': return 'patrol';
        case 'Oscillate': return 'oscillate';
        case 'Rotate': return 'rotate';
        case 'Pulse': return 'pulse';
        case 'FollowCamera': return 'camera';
        case 'Tilemap': return 'tilemap';
        case 'Player3D': return 'player3d';
        case 'Solid3D': return 'solid3d';
        case 'Physics3D': return 'physics3d';
        case 'FollowCamera3D': return 'followcamera3d';
        case 'Patrol3D': return 'patrol3d';
        case 'Oscillate3D': return 'oscillate3d';
        case 'Rotate3D': return 'rotate3d';
        case 'Boss3D': return 'boss3d';
        default: return name.toLowerCase();
    }
  };

  const toggleBehaviorExpand = (behaviorName: string) => {
    setExpandedBehaviors(prev => {
        const next = new Set(prev);
        if (next.has(behaviorName)) next.delete(behaviorName);
        else next.add(behaviorName);
        return next;
    });
  };

  const handleUpdateBehaviorProperty = (behaviorName: string, propKey: string, newValue: any) => {
    if (!selectedObject) return;
    const nextBehaviors = selectedObject.behaviors?.map(b => {
        if (b.name === behaviorName) {
            return {
                ...b,
                properties: {
                    ...(b.properties || {}),
                    [propKey]: newValue
                }
            };
        }
        return b;
    }) || [];
    handleUpdate({ behaviors: nextBehaviors });
  };
  
  const activeScene = projectData.scenes.find(s => s.id === projectData.activeSceneId) ?? null;

  const handleCreateHealthBar = () => {
    if (!selectedObject || !activeScene) return;
    
    const hbId = createUniqueId();
    const existingHBs = activeScene.gameObjects.filter(o => o.isHealthBar) || [];
    const newHealthBar: GameObject = {
        id: hbId,
        name: `Barra_Vida_${selectedObject.name}`,
        x: 20,
        y: 20 + existingHBs.length * 55,
        width: 160,
        height: 45,
        color: '#252525',
        zIndex: 100,
        isUI: true,
        isHealthBar: true,
        healthBarTarget: selectedObject.name,
        text: '',
        variables: [],
        scripts: []
    };
    
    const updatedGameObjects = [...activeScene.gameObjects, newHealthBar];
    const updatedScenes = projectData.scenes.map(s => {
        if (s.id === activeScene.id) {
            return { ...s, gameObjects: updatedGameObjects };
        }
        return s;
    });
    
    onUpdateProjectData({ scenes: updatedScenes });
  };

  const toggleSection = (id: string) => {
    setOpenSections(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
    });
  };

  const handleUpdate = (updates: Partial<GameObject>) => {
    if (!selectedObject) return;
    onUpdateObject(selectedObject.id, updates);
  };

  const onUpdateScene = (updates: Partial<Scene>) => {
    if (!activeScene) return;
    const newScenes = projectData.scenes.map(s => s.id === activeScene.id ? {...s, ...updates} : s);
    onUpdateProjectData({ scenes: newScenes });
  };

  if (width <= 32) {
    return (
        <div className="flex flex-col items-center py-4 gap-4 bg-[#111319] h-full border-l border-white/[0.08]">
            <button type="button" onClick={onToggleCollapse} className="text-gray-500 hover:text-white transition-colors cursor-pointer"><ChevronRight className="rotate-180" size={18} /></button>
            <div className="h-[1px] w-4 bg-white/10" />
            <button type="button" onClick={onToggleCollapse} className="text-gray-400 hover:text-white cursor-pointer" title="Mostrar Inspector"><Settings size={17} /></button>
        </div>
    );
  }

  if (isSelectingAsset && selectedObject) {
    const isImage = selectingAssetType === 'image';
    const isVideo = selectingAssetType === 'video';
    const isAudio = selectingAssetType === 'audio';
    const isModel3D = selectingAssetType === '3d-model';

    const imageAssets = projectData.assets?.filter(a => a.type === 'image') || [];
    const videoAssets = projectData.assets?.filter(a => a.type === 'video') || [];
    const audioAssets = projectData.assets?.filter(a => a.type === 'audio') || [];
    const model3DAssets = projectData.assets?.filter(a => a.type === '3d-model') || [];

    const currentAssets = isImage ? imageAssets : isVideo ? videoAssets : isModel3D ? model3DAssets : audioAssets;

    return (
      <div className="flex flex-col h-full bg-[#111319] select-none border-l border-white/[0.08]">
        {/* Header */}
        <div className="h-10 px-3 flex items-center gap-2 border-b border-white/[0.08] bg-[#0d0f15]">
          <button 
            type="button"
            onClick={() => setIsSelectingAsset(false)}
            className="p-1 hover:bg-white/[0.06] rounded-lg text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft size={16} />
          </button>
          <span className="text-xs font-semibold text-gray-200">
            {isImage ? 'Seleccionar Sprite' : isVideo ? 'Seleccionar Video' : isModel3D ? 'Seleccionar Modelo 3D' : 'Seleccionar Audio'}
          </span>
        </div>
        
        {/* Tabs */}
        <div className="flex border-b border-white/[0.08] bg-[#0d0f15]">
          {(['image', 'video', 'audio', '3d-model'] as const).map(type => (
            <button 
              key={type}
              type="button"
              onClick={() => setSelectingAssetType(type)}
              className={`flex-1 py-2 text-[10px] font-semibold uppercase cursor-pointer transition-colors ${selectingAssetType === type ? 'text-indigo-400 border-b-2 border-indigo-500 bg-[#111319]' : 'text-gray-500 hover:text-gray-300'}`}
            >
              {type === '3d-model' ? '3D GLB' : type}
            </button>
          ))}
        </div>

        <div className="flex-grow p-2 overflow-y-auto custom-scrollbar space-y-2">
          {/* Subir archivo local */}
          <div className="space-y-1">
            <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">
              Subir nuevo
            </label>
            <label className="flex items-center gap-2 border border-[#333333] hover:border-indigo-500 rounded p-2 cursor-pointer bg-[#181818] text-gray-400 hover:text-white transition-all text-center">
              <Upload size={14} className="text-indigo-400" />
              <span className="text-[10px] font-bold">Seleccionar archivo</span>
              <input 
                type="file" 
                accept={isImage ? "image/*" : isVideo ? "video/*" : isModel3D ? ".glb,.gltf" : "audio/*"}
                className="hidden" 
                onChange={(e) => {
                  const inputEl = e.currentTarget;
                  const file = inputEl.files?.[0];
                  inputEl.value = '';
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = async (fileEvent) => {
                    let url = fileEvent.target?.result as string;
                    if (url) {
                      if (isImage) {
                        setPendingInspectorSheet({ fileName: file.name, dataUrl: url });
                        return;
                      }
                      try {
                        if (isVideo) url = await compressVideoBase64(url);
                        else if (isModel3D) url = await compressModel3DBase64(url);
                      } catch {}
                      if (onAddAsset) {
                        const newAsset: GameAsset = {
                          id: `asset_${Date.now()}`,
                          name: file.name,
                          type: selectingAssetType,
                          url: url
                        };
                        onAddAsset(newAsset);
                      }
                      if (isVideo) {
                        handleUpdate({ videoUrl: url, imageUrl: undefined, color: 'transparent', videoLoop: true, videoAutoplay: true, videoMuted: false });
                      } else if (isModel3D) {
                        handleUpdate({ modelUrl: url });
                      }
                      setIsSelectingAsset(false);
                    }
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            {pendingInspectorSheet && (
              <SpritesheetModal
                isOpen={true}
                fileName={pendingInspectorSheet.fileName}
                imageDataUrl={pendingInspectorSheet.dataUrl}
                defaultMode="single"
                allowSingleChoice={true}
                onCancel={() => setPendingInspectorSheet(null)}
                onConfirm={(result: SpritesheetSliceResult) => {
                  if (result.mode === 'single' && result.singleAsset) {
                    onAddAsset?.(result.singleAsset);
                    handleUpdate({ imageUrl: result.singleAsset.url, videoUrl: undefined, color: 'transparent' });
                  } else if (result.mode === 'spritesheet' && result.frameAssets && result.animation) {
                    if (onSaveSpritesheetBundle) {
                      onSaveSpritesheetBundle(result.frameAssets, result.animation);
                    } else {
                      if (onAddAssetsBatch) onAddAssetsBatch(result.frameAssets);
                      else if (onAddAsset) result.frameAssets.forEach(a => onAddAsset(a));
                      onUpdateProjectData({
                        animations: [...(projectData.animations || []), result.animation],
                      });
                    }
                    const firstUrl = result.frameAssets[0]?.url;
                    handleUpdate({
                      ...(firstUrl ? { imageUrl: firstUrl, videoUrl: undefined, color: 'transparent' } : {}),
                      animations: [...(selectedObject.animations || []), result.animation],
                    });
                  }
                  setPendingInspectorSheet(null);
                  setIsSelectingAsset(false);
                }}
              />
            )}
          </div>

          {/* Grid de assets preestablecidos del proyecto */}
          <div className="space-y-1">
            <div className="flex justify-between items-center py-1">
              <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">
                Galería ({currentAssets.length})
              </label>
              {((isImage && selectedObject.imageUrl) || (isVideo && selectedObject.videoUrl) || (isModel3D && selectedObject.modelUrl)) && (
                <button 
                  onClick={() => {
                    if (isImage) handleUpdate({ imageUrl: undefined, color: '#eab308' });
                    else if (isVideo) handleUpdate({ videoUrl: undefined, color: '#eab308' });
                    else if (isModel3D) handleUpdate({ modelUrl: undefined });
                    setIsSelectingAsset(false);
                  }}
                  className="text-[9px] text-red-400 hover:text-red-300 font-bold uppercase transition-colors"
                >
                  Quitar
                </button>
              )}
            </div>

            {currentAssets.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-4 border border-dashed border-[#333333] rounded bg-[#181818]/60 text-gray-500">
                <span className="text-[9px] uppercase font-bold tracking-wider">No hay elementos</span>
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-1">
                {currentAssets.map((asset) => {
                  const isCurrent = isImage ? selectedObject.imageUrl === asset.url : isVideo ? selectedObject.videoUrl === asset.url : isModel3D ? selectedObject.modelUrl === asset.url : false;
                  return (
                    <div key={asset.id} className="relative group aspect-square">
                      <button
                        type="button"
                        onClick={() => {
                          if (isImage) {
                            handleUpdate({ imageUrl: asset.url, videoUrl: undefined, color: 'transparent' });
                          } else if (isVideo) {
                            handleUpdate({ videoUrl: asset.url, imageUrl: undefined, color: 'transparent', videoLoop: true, videoAutoplay: true, videoMuted: false });
                          } else if (isModel3D) {
                            handleUpdate({ modelUrl: asset.url });
                          }
                          setIsSelectingAsset(false);
                        }}
                        className={`w-full h-full rounded border bg-[#151515] p-0.5 overflow-hidden flex items-center justify-center transition-all ${
                          isCurrent 
                            ? 'border-indigo-500 bg-indigo-950/20' 
                            : 'border-[#333333] hover:border-gray-500'
                        }`}
                        title={asset.name}
                      >
                        {isImage ? (
                          <img src={asset.url} className="max-w-full max-h-full object-contain" />
                        ) : (
                          <div className="flex flex-col items-center justify-center">
                            {isAudio ? <Zap size={14} className="text-amber-400" /> : isModel3D ? <Box size={14} className="text-emerald-400" /> : <Film size={14} className="text-indigo-400" />}
                          </div>
                        )}
                      </button>
                      {onDeleteAsset && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteAsset(asset.id);
                          }}
                          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600/90 hover:bg-red-500 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow z-10"
                          title={`Eliminar ${asset.name}`}
                        >
                          <Trash2 size={9} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#111319] select-none border-l border-white/[0.08]">
      {/* Header */}
      <div className="h-10 px-3 flex items-center justify-between border-b border-white/[0.08] bg-[#0d0f15]">
        <div className="flex items-center gap-2">
            <Settings size={14} className="text-indigo-400" />
            <span className="text-xs font-semibold text-gray-200">Inspector</span>
        </div>
        <button type="button" onClick={onToggleCollapse} className="p-1 hover:bg-white/[0.06] rounded-lg text-gray-500 hover:text-white transition-colors cursor-pointer">
            <ChevronRight size={16} />
        </button>
      </div>

      <div className="flex-grow overflow-y-auto custom-scrollbar">
        {selectedObject ? (
          <div className="flex flex-col">
            {/* Base Info */}
            <div className="p-3 bg-[#141720] border-b border-white/[0.08]">
                <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-xl bg-[#0d0f15] flex items-center justify-center border border-white/[0.09] shrink-0">
                        {selectedObject.imageUrl ? (
                            <img src={selectedObject.imageUrl} className="w-8 h-8 object-contain" />
                        ) : (
                            <Box size={20} className="text-indigo-400" />
                        )}
                    </div>
                    <div className="flex-grow min-w-0">
                        <CompactInput 
                            value={selectedObject.name} 
                            onChange={(val) => handleUpdate({ name: val as string })} 
                        />
                        <span className="text-[10px] font-mono tabular-nums text-gray-500 mt-1 block">ID: {selectedObject.id}</span>
                    </div>
                </div>
                <div className="flex gap-1.5">
                    <button type="button" onClick={() => onCloneObject(selectedObject.id)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-[#171a23] hover:bg-[#1e222d] border border-white/[0.08] rounded-lg text-[10px] font-semibold text-gray-300 hover:text-white transition-colors cursor-pointer">
                        <Copy size={12} /> Duplicar
                    </button>
                    <button type="button" onClick={() => onDeleteObject(selectedObject.id)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-red-500/10 hover:bg-red-500/20 rounded-lg text-[10px] font-semibold text-red-400 transition-colors border border-red-500/20 cursor-pointer">
                        <Trash2 size={12} /> Eliminar
                    </button>
                </div>
                {onSaveAsGlobalObject && (
                    <div className="flex gap-1 mt-1.5">
                        <button
                            type="button"
                            data-testid="inspector-save-global-btn"
                            onClick={() => {
                                const template = buildGlobalObjectTemplate(selectedObject, activeScene?.gameObjects || []);
                                onSaveAsGlobalObject(template);
                            }}
                            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-amber-600/20 hover:bg-amber-600/35 rounded text-[10px] font-bold text-amber-300 hover:text-amber-200 transition-colors border border-amber-500/30"
                            title="Guardar este objeto idéntico (con su modelo 3D, apariencia, hijos y scripts) en Objetos Globales"
                        >
                            <Globe size={12} /> Hacer Objeto Global (Idéntico)
                        </button>
                        {onOpenGlobalObjects && (
                            <button
                                type="button"
                                onClick={onOpenGlobalObjects}
                                className="px-2.5 py-1.5 bg-[#252525] hover:bg-[#323232] rounded text-[10px] font-bold text-gray-300 border border-[#3a3a3a] transition-colors"
                                title="Abrir Ventana de Objetos Globales"
                            >
                                Ventana
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Multiplayer (Player 1 - 8) */}
            <SectionHeader
                title="Multijugador (Player 1–8)"
                icon={<Users size={14} className="text-cyan-400" />}
                isOpen={openSections.has('multiplayerObject')}
                onToggle={() => toggleSection('multiplayerObject')}
            />
            {openSections.has('multiplayerObject') && (
                <div className="bg-[#1a1a1a]/40 pb-1.5">
                    <PropertyRow label="Modo Jugador">
                        <select
                            data-testid="inspector-player-number-select"
                            value={selectedObject.playerNumber || 0}
                            onChange={e => {
                                const num = Number(e.target.value) || 0;
                                const updates: Partial<GameObject> = {
                                    playerNumber: num > 0 ? num : undefined,
                                };
                                if (num > 0 && !selectedObject.playerControls) {
                                    updates.playerControls = { preset: 'auto' };
                                }
                                if (Array.isArray(selectedObject.behaviors) && selectedObject.behaviors.some(b => b.name === 'MultiplayerTag')) {
                                    updates.behaviors = selectedObject.behaviors.map(b =>
                                        b.name === 'MultiplayerTag'
                                            ? { ...b, properties: { ...(b.properties || {}), playerNumber: num } }
                                            : b
                                    );
                                }
                                handleUpdate(updates);
                            }}
                            className="w-full bg-[#0d0f15] border border-white/[0.08] hover:border-white/[0.16] focus:border-cyan-500 rounded-md px-2 py-1 text-[11px] text-cyan-300 font-semibold focus:outline-none cursor-pointer"
                        >
                            <option value={0}>Ninguno (Normal)</option>
                            {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (
                                <option key={n} value={n}>Player {n} (Jugador {n})</option>
                            ))}
                        </select>
                    </PropertyRow>

                    {(selectedObject.playerNumber || 0) > 0 && (
                        <>
                            <PropertyRow label="Esquema Teclas">
                                <select
                                    data-testid="inspector-player-controls-preset"
                                    value={selectedObject.playerControls?.preset || 'auto'}
                                    onChange={e => {
                                        const preset = e.target.value as NonNullable<GameObject['playerControls']>['preset'];
                                        handleUpdate({
                                            playerControls: {
                                                ...(selectedObject.playerControls || {}),
                                                preset,
                                            },
                                        });
                                    }}
                                    className="w-full bg-[#0d0f15] border border-white/[0.08] hover:border-white/[0.16] focus:border-cyan-500 rounded-md px-2 py-1 text-[11px] text-gray-200 focus:outline-none cursor-pointer"
                                >
                                    <option value="auto">Auto (Según Player {selectedObject.playerNumber})</option>
                                    <option value="wasd">WASD + Espacio</option>
                                    <option value="arrows">Flechas + Enter</option>
                                    <option value="ijkl">IJKL + U/O</option>
                                    <option value="numpad">Numpad (4/6/8/5)</option>
                                    <option value="custom">Personalizado (Teclas manuales)</option>
                                </select>
                            </PropertyRow>

                            {selectedObject.playerControls?.preset === 'custom' && (
                                <div className="px-3 py-2 bg-[#12141c] border-y border-white/[0.05] grid grid-cols-2 gap-1.5">
                                    {(
                                        [
                                            { k: 'left', label: 'Izq', def: 'a' },
                                            { k: 'right', label: 'Der', def: 'd' },
                                            { k: 'up', label: 'Arriba', def: 'w' },
                                            { k: 'down', label: 'Abajo', def: 's' },
                                            { k: 'jump', label: 'Salto', def: 'space' },
                                            { k: 'attack', label: 'Ataque', def: 'f' },
                                            { k: 'run', label: 'Correr', def: 'shift' },
                                        ] as const
                                    ).map(item => (
                                        <label key={item.k} className="flex items-center gap-1.5 text-[10px] text-gray-400">
                                            <span className="w-10 truncate">{item.label}</span>
                                            <input
                                                type="text"
                                                placeholder={item.def}
                                                value={(selectedObject.playerControls as any)?.[item.k] ?? ''}
                                                onChange={e =>
                                                    handleUpdate({
                                                        playerControls: {
                                                            ...(selectedObject.playerControls || { preset: 'custom' }),
                                                            [item.k]: e.target.value.trim().toLowerCase(),
                                                        },
                                                    })
                                                }
                                                className="w-full bg-[#090a0f] border border-white/[0.08] rounded px-1.5 py-0.5 text-[10px] font-mono text-cyan-200 focus:outline-none focus:border-cyan-500"
                                            />
                                        </label>
                                    ))}
                                </div>
                            )}
                        </>
                    )}

                    <PropertyRow label="En Selector">
                        <label className="flex items-center gap-2 py-1 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={selectedObject.playerSelectable !== false && ((selectedObject.playerNumber || 0) > 0 || (selectedObject.behaviors || []).some(b => ['PlatformerCharacter', 'TopDownRPGMovement', 'Player3D'].includes(b.name)))}
                                onChange={e => handleUpdate({ playerSelectable: e.target.checked })}
                                className="w-3.5 h-3.5 rounded border-[#333333] bg-[#1a1a1a] accent-cyan-500 cursor-pointer"
                            />
                            <span className="text-[10px] text-gray-300">Elegible al entrar en escena</span>
                        </label>
                    </PropertyRow>

                    {selectedObject.playerSelectable !== false && ((selectedObject.playerNumber || 0) > 0 || (selectedObject.behaviors || []).some(b => ['PlatformerCharacter', 'TopDownRPGMovement', 'Player3D'].includes(b.name))) && (
                        <PropertyRow label="Nombre Tipo">
                            <CompactInput
                                value={selectedObject.playerRoleLabel ?? ''}
                                placeholder={selectedObject.name}
                                onChange={val => handleUpdate({ playerRoleLabel: String(val) })}
                            />
                        </PropertyRow>
                    )}
                </div>
            )}

            {/* Equipos / Facciones del Objeto */}
            <SectionHeader
                title="Equipos / Facciones"
                icon={<Shield size={14} className="text-amber-400" />}
                isOpen={openSections.has('objectTeam')}
                onToggle={() => toggleSection('objectTeam')}
            />
            {openSections.has('objectTeam') && (() => {
                const configuredTeams = (projectData.teams && projectData.teams.length > 0) ? projectData.teams : DEFAULT_INSPECTOR_TEAMS;
                const extraTeamNames = Array.from(new Set(
                    (projectData.scenes || []).flatMap(sc => (sc.gameObjects || []).map(o => o.team).filter(Boolean) as string[])
                )).filter(name => !configuredTeams.some(t => t.name.toLowerCase() === name.toLowerCase()));
                const currentTeamCfg = configuredTeams.find(t => t.name.toLowerCase() === String(selectedObject.team || '').toLowerCase());

                const createAndAssignTeam = () => {
                    const cleanName = newTeamName.trim();
                    if (!cleanName) return;
                    const baseList = (projectData.teams && projectData.teams.length > 0) ? [...projectData.teams] : [...DEFAULT_INSPECTOR_TEAMS];
                    const existing = baseList.find(t => t.name.toLowerCase() === cleanName.toLowerCase());
                    const nextTeam: TeamConfig = {
                        id: existing?.id || `team_${Date.now()}`,
                        name: cleanName,
                        role: newTeamRole,
                        color: newTeamColor,
                        invincible: newTeamRole === 'invincible' ? true : newTeamInvincible,
                        contactDamage: Number(newTeamContactDamage) || 0,
                        destroyOnEnemyHit: newTeamRole === 'invincible' ? true : newTeamDestroyEnemy,
                        friendlyFire: false,
                    };
                    const updatedTeams = existing
                        ? baseList.map(t => t.id === existing.id ? nextTeam : t)
                        : [...baseList, nextTeam];
                    onUpdateProjectData({ teams: updatedTeams });
                    handleUpdate({
                        team: cleanName,
                        ...(nextTeam.invincible ? { isInvincible: true } : {}),
                    });
                    setNewTeamName('');
                    setShowQuickCreateTeam(false);
                };

                return (
                    <div className="bg-[#1a1a1a]/40 pb-2">
                        <PropertyRow label="Equipo">
                            <div className="flex items-center gap-1.5 py-1">
                                {currentTeamCfg && (
                                    <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                                        style={{ backgroundColor: currentTeamCfg.color }}
                                        title={TEAM_ROLE_LABELS[currentTeamCfg.role]}
                                    />
                                )}
                                <select
                                    value={selectedObject.team || ''}
                                    onChange={e => handleUpdate({ team: e.target.value || undefined })}
                                    className="flex-1 bg-[#161616] border border-[#2a2a2a] hover:border-[#444444] focus:border-amber-500 rounded px-1.5 py-1 text-[11px] font-semibold text-amber-200 focus:outline-none"
                                >
                                    <option value="">-- Sin equipo --</option>
                                    {configuredTeams.map(tm => (
                                        <option key={tm.id} value={tm.name}>
                                            {tm.name} ({TEAM_ROLE_LABELS[tm.role] || tm.role})
                                        </option>
                                    ))}
                                    {extraTeamNames.map(extraName => (
                                        <option key={extraName} value={extraName}>{extraName}</option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    onClick={() => setShowQuickCreateTeam(v => !v)}
                                    className="px-2 py-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 rounded text-[10px] font-bold cursor-pointer shrink-0"
                                    title="Crear nuevo equipo"
                                >
                                    + Equipo
                                </button>
                            </div>
                        </PropertyRow>

                        <PropertyRow label="Invencible">
                            <label className="flex items-center gap-2 py-1 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={selectedObject.isInvincible === true}
                                    onChange={e => handleUpdate({ isInvincible: e.target.checked })}
                                    className="w-3.5 h-3.5 rounded border-[#333333] bg-[#1a1a1a] accent-amber-400 cursor-pointer"
                                />
                                <span className="text-[10px] text-gray-300">
                                    {selectedObject.isInvincible || currentTeamCfg?.invincible
                                        ? 'Inmune a daño'
                                        : 'Recibe daño normal'}
                                </span>
                            </label>
                        </PropertyRow>

                        {currentTeamCfg && (
                            <div className="mx-2.5 mt-1 px-2 py-1 rounded bg-[#141720] border border-white/[0.06] flex flex-wrap items-center gap-1.5 text-[9px] text-gray-300">
                                <span className="px-1.5 py-0.5 rounded font-bold text-black" style={{ backgroundColor: currentTeamCfg.color }}>
                                    {TEAM_ROLE_LABELS[currentTeamCfg.role] || currentTeamCfg.role}
                                </span>
                                {(currentTeamCfg.invincible || selectedObject.isInvincible) && (
                                    <span className="px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-300 font-semibold">🛡️ Invencible</span>
                                )}
                                {Number(currentTeamCfg.contactDamage || 0) > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-semibold">⚔️ Daño contacto: {currentTeamCfg.contactDamage}</span>
                                )}
                                {currentTeamCfg.destroyOnEnemyHit && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">⚡ Derrota enemigos al tocar</span>
                                )}
                            </div>
                        )}

                        {showQuickCreateTeam && (
                            <div className="mx-2 mt-2 p-2.5 rounded-lg bg-[#12141c] border border-amber-500/30 space-y-2">
                                <div className="text-[10px] font-bold text-amber-300 uppercase tracking-wider">Nuevo Equipo</div>
                                <div className="flex gap-1.5">
                                    <input
                                        type="text"
                                        placeholder="Ej: Héroes, Jefe, Estrella..."
                                        value={newTeamName}
                                        onChange={e => setNewTeamName(e.target.value)}
                                        className="flex-1 bg-[#0d0f15] border border-white/[0.1] rounded px-2 py-1 text-[11px] text-white focus:outline-none focus:border-amber-400"
                                    />
                                    <input
                                        type="color"
                                        value={newTeamColor}
                                        onChange={e => setNewTeamColor(e.target.value)}
                                        className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                                    />
                                </div>
                                <select
                                    value={newTeamRole}
                                    onChange={e => {
                                        const r = e.target.value as TeamRole;
                                        setNewTeamRole(r);
                                        if (r === 'invincible') {
                                            setNewTeamInvincible(true);
                                            setNewTeamDestroyEnemy(true);
                                            setNewTeamContactDamage(0);
                                            setNewTeamColor('#facc15');
                                        } else if (r === 'enemy') {
                                            setNewTeamInvincible(false);
                                            setNewTeamDestroyEnemy(false);
                                            setNewTeamContactDamage(10);
                                            setNewTeamColor('#ef4444');
                                        } else if (r === 'player') {
                                            setNewTeamInvincible(false);
                                            setNewTeamContactDamage(0);
                                            setNewTeamColor('#22d3ee');
                                        }
                                    }}
                                    className="w-full bg-[#0d0f15] border border-white/[0.1] rounded px-2 py-1 text-[10px] text-gray-200 focus:outline-none"
                                >
                                    <option value="player">Controlador / Jugador</option>
                                    <option value="invincible">Invencible</option>
                                    <option value="enemy">Enemigo</option>
                                    <option value="ally">Aliado</option>
                                    <option value="neutral">Neutral</option>
                                    <option value="custom">Personalizado</option>
                                </select>
                                <div className="flex items-center justify-between gap-2 text-[10px] text-gray-300">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={newTeamRole === 'invincible' || newTeamInvincible}
                                            onChange={e => setNewTeamInvincible(e.target.checked)}
                                            className="accent-amber-400"
                                        />
                                        <span>Invencible</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={newTeamRole === 'invincible' || newTeamDestroyEnemy}
                                            onChange={e => setNewTeamDestroyEnemy(e.target.checked)}
                                            className="accent-amber-400"
                                        />
                                        <span>Derrota enemigos</span>
                                    </label>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10px] text-gray-300">
                                    <span>Daño al colisionar:</span>
                                    <input
                                        type="number"
                                        min="0"
                                        value={newTeamContactDamage}
                                        onChange={e => setNewTeamContactDamage(Math.max(0, Number(e.target.value) || 0))}
                                        className="w-16 bg-[#0d0f15] border border-white/[0.1] rounded px-1.5 py-0.5 text-[11px] text-right text-white"
                                    />
                                </div>
                                <div className="flex gap-1.5">
                                    <button
                                        type="button"
                                        onClick={createAndAssignTeam}
                                        className="flex-1 py-1 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded text-[10px] cursor-pointer transition-colors"
                                    >
                                        Crear y Asignar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowQuickCreateTeam(false)}
                                        className="px-2.5 py-1 bg-[#222530] hover:bg-[#2d3140] text-gray-300 rounded text-[10px] cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Transform */}
            <SectionHeader 
                title="Transformar" 
                icon={<Grid size={14} />} 
                isOpen={openSections.has('transform')}
                onToggle={() => toggleSection('transform')}
            />
            {openSections.has('transform') && (
                <div className="bg-[#1a1a1a]/40 pb-1">
                    <PropertyRow label="Posición">
                        <div className="flex gap-2 py-1">
                            <div className="flex items-center gap-1 flex-1">
                                <span className="text-[10px] text-red-500 font-bold opacity-70">X</span>
                                <CompactInput type="number" value={selectedObject.x} onChange={val => handleUpdate({ x: val as number })} />
                            </div>
                            <div className="flex items-center gap-1 flex-1">
                                <span className="text-[10px] text-green-500 font-bold opacity-70">Y</span>
                                <CompactInput type="number" value={selectedObject.y} onChange={val => handleUpdate({ y: val as number })} />
                            </div>
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Dimensión">
                        <div className="flex gap-2 py-1">
                            <div className="flex items-center gap-1 flex-1">
                                <span className="text-[10px] text-gray-500 font-bold">W</span>
                                <CompactInput type="number" value={selectedObject.width} onChange={val => handleUpdate({ width: val as number })} />
                            </div>
                            <div className="flex items-center gap-1 flex-1">
                                <span className="text-[10px] text-gray-500 font-bold">H</span>
                                <CompactInput type="number" value={selectedObject.height} onChange={val => handleUpdate({ height: val as number })} />
                            </div>
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Escala">
                        <div className="flex gap-2 py-1">
                            <div className="flex items-center gap-1 flex-1">
                                <span className="text-[10px] text-gray-500">X</span>
                                <CompactInput type="number" value={selectedObject.scaleX ?? 1} onChange={val => handleUpdate({ scaleX: val as number })} />
                            </div>
                            <div className="flex items-center gap-1 flex-1">
                                <span className="text-[10px] text-gray-500">Y</span>
                                <CompactInput type="number" value={selectedObject.scaleY ?? 1} onChange={val => handleUpdate({ scaleY: val as number })} />
                            </div>
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Rotación">
                        <CompactInput type="number" value={selectedObject.rotation || 0} onChange={val => handleUpdate({ rotation: val as number })} />
                    </PropertyRow>
                    <PropertyRow label="Z-Index">
                        <CompactInput type="number" value={selectedObject.zIndex || 0} onChange={val => handleUpdate({ zIndex: val as number })} />
                    </PropertyRow>
                    <PropertyRow label="Padre">
                        {(() => {
                            const sceneObjs = activeScene?.gameObjects || [];
                            const objMap = new Map<number, GameObject>(sceneObjs.map(o => [o.id, o]));
                            const validParents = sceneObjs.filter(
                                o => o.id !== selectedObject.id && !wouldCreateParentCycle(selectedObject.id, o.id, objMap)
                            );
                            return (
                                <select
                                    data-testid="inspector-parent-select"
                                    value={selectedObject.parentId || ''}
                                    onChange={e => {
                                        const nextParentId = e.target.value ? Number(e.target.value) : null;
                                        const updates = reparentGameObjectUpdates(selectedObject.id, nextParentId, sceneObjs);
                                        if (updates) {
                                            handleUpdate(updates);
                                        }
                                    }}
                                    className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[11px] text-gray-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-all cursor-pointer"
                                >
                                    <option value="">(Ninguno)</option>
                                    {validParents.map(obj => (
                                        <option key={obj.id} value={obj.id}>{obj.name}</option>
                                    ))}
                                </select>
                            );
                        })()}
                    </PropertyRow>
                </div>
            )}

            {/* 3D Properties */}
            <SectionHeader
                title="Propiedades 3D"
                icon={<Box size={14} className="text-emerald-400" />}
                isOpen={openSections.has('properties3d')}
                onToggle={() => toggleSection('properties3d')}
            />
            {openSections.has('properties3d') && (() => {
                const pos3d = getObject3DPosition(selectedObject);
                const rot3d = getObject3DRotation(selectedObject);
                const dim3d = getObject3DDimensions(selectedObject);
                const activeShape = selectedObject.shape3D || inferShape3D(selectedObject);
                const radToDeg = (r: number) => Math.round((r * 180) / Math.PI);
                const degToRad = (d: number) => (d * Math.PI) / 180;

                const updatePos3D = (axis: 'x' | 'y' | 'z', val: number) => {
                    const nextPos = { ...pos3d, [axis]: val };
                    const updates: Partial<GameObject> = { position3D: nextPos };
                    if (axis === 'x') updates.x = Math.round(nextPos.x * 50 - (selectedObject.width || 40) / 2);
                    if (axis === 'z') updates.y = Math.round(nextPos.z * 50 - (selectedObject.height || 40) / 2);
                    handleUpdate(updates);
                };

                const updateRot3D = (axis: 'x' | 'y' | 'z', degVal: number) => {
                    const nextRot = { ...rot3d, [axis]: degToRad(degVal) };
                    const updates: Partial<GameObject> = { rotation3D: nextRot };
                    if (axis === 'y') updates.rotation = degVal;
                    handleUpdate(updates);
                };

                const updateScale3D = (axis: 'x' | 'y' | 'z', val: number) => {
                    const safeVal = Math.max(0.05, val);
                    const nextScale = { x: dim3d.w, y: dim3d.h, z: dim3d.d, [axis]: safeVal };
                    handleUpdate({ scale3D: nextScale });
                };

                return (
                    <div className="bg-[#1a1a1a]/40 pb-2">
                        <PropertyRow label="Forma 3D">
                            <select
                                value={activeShape}
                                onChange={e => handleUpdate({ shape3D: e.target.value as Shape3D })}
                                className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-emerald-500 rounded px-1.5 py-1 text-[11px] text-emerald-300 font-semibold focus:outline-none cursor-pointer"
                            >
                                {SHAPE_3D_LABELS.map(s => (
                                    <option key={s.value} value={s.value}>{s.label}</option>
                                ))}
                            </select>
                        </PropertyRow>
                        <PropertyRow label="Modelo GLB">
                            <div className="flex items-center gap-1 py-0.5">
                                <button
                                    onClick={() => {
                                        setSelectingAssetType('3d-model');
                                        setIsSelectingAsset(true);
                                    }}
                                    className="flex-1 py-1 px-2 rounded bg-[#262626] hover:bg-emerald-600/30 border border-[#383838] hover:border-emerald-500 text-[10px] text-gray-200 font-semibold truncate"
                                >
                                    {selectedObject.modelUrl ? '✓ Modelo 3D asignado' : '+ Elegir .GLB/.GLTF'}
                                </button>
                                {selectedObject.modelUrl && (
                                    <button
                                        onClick={() => handleUpdate({ modelUrl: undefined })}
                                        className="px-1.5 py-1 rounded bg-red-950/60 hover:bg-red-800 text-[10px] text-red-300"
                                        title="Quitar modelo 3D"
                                    >
                                        &times;
                                    </button>
                                )}
                            </div>
                        </PropertyRow>
                        <PropertyRow label="Posición 3D">
                            <div className="flex gap-1 py-1">
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-red-400 font-bold">X</span>
                                    <CompactInput type="number" value={Number(pos3d.x.toFixed(2))} onChange={v => updatePos3D('x', Number(v))} />
                                </div>
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-emerald-400 font-bold">Y</span>
                                    <CompactInput type="number" value={Number(pos3d.y.toFixed(2))} onChange={v => updatePos3D('y', Number(v))} />
                                </div>
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-sky-400 font-bold">Z</span>
                                    <CompactInput type="number" value={Number(pos3d.z.toFixed(2))} onChange={v => updatePos3D('z', Number(v))} />
                                </div>
                            </div>
                        </PropertyRow>
                        <PropertyRow label="Rotación 3D (°)">
                            <div className="flex gap-1 py-1">
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-gray-400">X</span>
                                    <CompactInput type="number" value={radToDeg(rot3d.x)} onChange={v => updateRot3D('x', Number(v))} />
                                </div>
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-gray-400">Y</span>
                                    <CompactInput type="number" value={radToDeg(rot3d.y)} onChange={v => updateRot3D('y', Number(v))} />
                                </div>
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-gray-400">Z</span>
                                    <CompactInput type="number" value={radToDeg(rot3d.z)} onChange={v => updateRot3D('z', Number(v))} />
                                </div>
                            </div>
                        </PropertyRow>
                        <PropertyRow label="Tamaño 3D (m)">
                            <div className="flex gap-1 py-1">
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-gray-400">W</span>
                                    <CompactInput type="number" value={Number(dim3d.w.toFixed(2))} onChange={v => updateScale3D('x', Number(v))} />
                                </div>
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-gray-400">H</span>
                                    <CompactInput type="number" value={Number(dim3d.h.toFixed(2))} onChange={v => updateScale3D('y', Number(v))} />
                                </div>
                                <div className="flex items-center gap-0.5 flex-1">
                                    <span className="text-[9px] text-gray-400">D</span>
                                    <CompactInput type="number" value={Number(dim3d.d.toFixed(2))} onChange={v => updateScale3D('z', Number(v))} />
                                </div>
                            </div>
                        </PropertyRow>
                        <PropertyRow label="Rugosidad">
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.05"
                                value={selectedObject.roughness3D ?? 0.5}
                                onChange={e => handleUpdate({ roughness3D: parseFloat(e.target.value) })}
                                className="w-full accent-emerald-500 h-1 bg-[#151515] rounded-full appearance-none my-2"
                            />
                        </PropertyRow>
                        <PropertyRow label="Metálico">
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.05"
                                value={selectedObject.metalness3D ?? 0.15}
                                onChange={e => handleUpdate({ metalness3D: parseFloat(e.target.value) })}
                                className="w-full accent-emerald-500 h-1 bg-[#151515] rounded-full appearance-none my-2"
                            />
                        </PropertyRow>
                        <PropertyRow label="Emisivo 3D">
                            <div className="flex items-center gap-2 py-1">
                                <input
                                    type="color"
                                    value={selectedObject.emissive3D || '#000000'}
                                    onChange={e => handleUpdate({ emissive3D: e.target.value, emissiveIntensity3D: selectedObject.emissiveIntensity3D ?? 0.5 })}
                                    className="w-7 h-5 rounded border border-[#333333] bg-transparent cursor-pointer"
                                />
                                <CompactInput
                                    type="number"
                                    value={selectedObject.emissiveIntensity3D ?? 0}
                                    onChange={v => handleUpdate({ emissiveIntensity3D: Math.max(0, Number(v)) })}
                                />
                            </div>
                        </PropertyRow>
                        {activeShape === 'light' && (
                            <PropertyRow label="Luz (Int/Alc)">
                                <div className="flex gap-1 py-1">
                                    <CompactInput
                                        type="number"
                                        value={selectedObject.lightIntensity3D ?? 2}
                                        onChange={v => handleUpdate({ lightIntensity3D: Math.max(0, Number(v)) })}
                                    />
                                    <CompactInput
                                        type="number"
                                        value={selectedObject.lightDistance3D ?? 18}
                                        onChange={v => handleUpdate({ lightDistance3D: Math.max(1, Number(v)) })}
                                    />
                                </div>
                            </PropertyRow>
                        )}
                    </div>
                );
            })()}

            {/* Appearance */}
            <SectionHeader 
                title="Apariencia" 
                icon={<ImageIcon size={14} />} 
                isOpen={openSections.has('appearance')}
                onToggle={() => toggleSection('appearance')}
            />
            {openSections.has('appearance') && (
                <div className="bg-[#1a1a1a]/40 p-3 space-y-3">
                    <div className="space-y-2">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Sprite de Imagen</label>
                        <div 
                          onClick={() => {
                            setSelectingAssetType('image');
                            setIsSelectingAsset(true);
                          }}
                          className="aspect-square w-full bg-[#151515] rounded border border-[#333333] flex flex-col items-center justify-center gap-2 p-4 relative group overflow-hidden shadow-inner cursor-pointer"
                        >
                            <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '10px 10px' }} />
                            {selectedObject.imageUrl ? (
                                <img src={selectedObject.imageUrl} className="max-w-full max-h-full object-contain relative z-10" />
                            ) : (
                                <>
                                    <ImageIcon size={24} className="text-gray-700" />
                                    <span className="text-[9px] text-gray-600 text-center uppercase tracking-widest font-bold">Sin Textura</span>
                                </>
                            )}
                            <div className="absolute inset-0 bg-indigo-600/75 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-20">
                                 <button className="px-3 py-1.5 bg-white text-indigo-600 rounded text-[10px] font-bold uppercase shadow-lg transform translate-y-2 group-hover:translate-y-0 transition-transform">Cambiar Sprite</button>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Video del Objeto (Con Audio)</label>
                        <div 
                          onClick={() => {
                            setSelectingAssetType('video');
                            setIsSelectingAsset(true);
                          }}
                          className="aspect-video w-full bg-[#151515] rounded border border-[#333333] flex flex-col items-center justify-center gap-2 p-2 relative group overflow-hidden shadow-inner cursor-pointer"
                        >
                            <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '10px 10px' }} />
                            {selectedObject.videoUrl ? (
                                <div className="flex flex-col items-center justify-center relative z-10">
                                    <Film size={24} className="text-indigo-400 mb-1" />
                                    <span className="text-[9px] text-gray-300 text-center truncate max-w-xs">{selectedObject.videoUrl.substring(0, 40)}...</span>
                                    {selectedObject.videoMuted === false ? (
                                        <span className="text-[8px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded font-mono mt-1">Con Audio</span>
                                    ) : (
                                        <span className="text-[8px] bg-gray-500/20 text-gray-400 px-1.5 py-0.5 rounded font-mono mt-1">Silenciado</span>
                                    )}
                                </div>
                            ) : (
                                <>
                                    <Film size={24} className="text-gray-700" />
                                    <span className="text-[9px] text-gray-600 text-center uppercase tracking-widest font-bold">Sin Video</span>
                                </>
                            )}
                            <div className="absolute inset-0 bg-indigo-600/75 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-20">
                                 <button className="px-3 py-1.5 bg-white text-indigo-600 rounded text-[10px] font-bold uppercase shadow-lg transform translate-y-2 group-hover:translate-y-0 transition-transform">Cambiar Video</button>
                            </div>
                        </div>
                    </div>
                    <PropertyRow label="Color">
                        <div className="flex gap-2">
                             <input 
                                type="color" 
                                value={selectedObject.color === 'transparent' ? '#000000' : selectedObject.color} 
                                onChange={e => handleUpdate({ color: e.target.value, imageUrl: undefined })}
                                className="w-8 h-5 rounded bg-transparent border border-[#333333] cursor-pointer"
                            />
                            <CompactInput value={selectedObject.color} onChange={v => handleUpdate({ color: v as string })} />
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Visibilidad">
                        <button 
                            onClick={() => handleUpdate({ visible: selectedObject.visible === false })}
                            className={`flex items-center gap-2 px-2 py-1 rounded text-[11px] transition-colors ${selectedObject.visible !== false ? 'text-indigo-400 bg-indigo-400/10' : 'text-gray-500 bg-gray-500/10'}`}
                        >
                            {selectedObject.visible !== false ? <Eye size={12} /> : <EyeOff size={12} />}
                            {selectedObject.visible !== false ? 'Visible' : 'Oculto'}
                        </button>
                    </PropertyRow>
                    <PropertyRow label="Opacidad">
                        <input 
                            type="range" min="0" max="1" step="0.1" 
                            value={selectedObject.opacity ?? 1} 
                            onChange={e => handleUpdate({ opacity: parseFloat(e.target.value) })}
                            className="w-full accent-indigo-500 h-1 bg-[#151515] rounded-full appearance-none mt-2"
                        />
                    </PropertyRow>
                    {selectedObject.videoUrl && (
                        <div className="mt-3 pt-2 border-t border-[#333333] space-y-2">
                            <div className="text-[10px] text-indigo-400 font-bold uppercase tracking-wider">Configuración de Video</div>
                            <PropertyRow label="Bucle (Loop)">
                                <button 
                                    onClick={() => handleUpdate({ videoLoop: selectedObject.videoLoop !== false ? false : true })}
                                    className={`flex items-center gap-2 px-2 py-1 rounded text-[11px] transition-colors ${selectedObject.videoLoop !== false ? 'text-indigo-400 bg-indigo-400/10' : 'text-gray-500 bg-gray-500/10'}`}
                                >
                                    {selectedObject.videoLoop !== false ? 'En bucle' : 'Reproducir una vez'}
                                </button>
                            </PropertyRow>
                            <PropertyRow label="Audio (Sonido)">
                                <button 
                                    onClick={() => handleUpdate({ videoMuted: selectedObject.videoMuted === false ? true : false })}
                                    className={`flex items-center gap-2 px-2 py-1 rounded text-[11px] transition-colors ${selectedObject.videoMuted === false ? 'text-indigo-400 bg-indigo-400/10' : 'text-gray-500 bg-gray-500/10'}`}
                                >
                                    {selectedObject.videoMuted === false ? 'Con Audio' : 'Silenciado'}
                                </button>
                            </PropertyRow>
                        </div>
                    )}
                </div>
            )}

            {/* End of Transform */}

            {/* UI Settings */}
            <SectionHeader 
                title="Interfaz de Usuario (UI) & Salud" 
                icon={<Eye size={14} className="text-emerald-400" />} 
                isOpen={openSections.has('uiSettings')}
                onToggle={() => toggleSection('uiSettings')}
            />
            {openSections.has('uiSettings') && (
                <div className="bg-[#1a1a1a]/40 p-3 space-y-3">
                    {selectedObject && !selectedObject.isUI && (
                        <div className="px-3 py-2.5 my-1 bg-emerald-950/20 border border-emerald-800/30 rounded-md space-y-1.5 shadow-inner">
                            <span className="text-[10px] uppercase font-bold text-emerald-400 tracking-wider block">❤️ Barra de Vida Instantánea</span>
                            <p className="text-[10px] text-gray-400 leading-relaxed">Genera un elemento de interfaz (UI) para mostrar el HP de <b>{selectedObject.name}</b> dinámicamente.</p>
                            <button
                                onClick={handleCreateHealthBar}
                                className="w-full py-1.5 text-[10px] font-bold bg-emerald-700/80 hover:bg-emerald-600 border border-emerald-600/50 hover:border-emerald-500 text-white rounded shadow-md transition-all active:scale-95 flex items-center justify-center gap-1 cursor-pointer"
                            >
                                ❤️ Crear Barra de Vida
                            </button>
                        </div>
                    )}
                    <PropertyRow label="Fijo en Pantalla (UI)">
                        <button 
                            onClick={() => handleUpdate({ isUI: selectedObject.isUI !== true })}
                            className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${selectedObject.isUI ? 'bg-indigo-600 border-indigo-500 text-white animate-pulse-subtle' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                        >
                            {selectedObject.isUI ? 'SÍ (FIJO EN PANTALLA)' : 'NO (EN MAPA DE ESCENA)'}
                        </button>
                    </PropertyRow>

                    {selectedObject.isUI && (
                        <>
                            <PropertyRow label="Es Barra de Salud">
                                <button 
                                    onClick={() => handleUpdate({ isHealthBar: selectedObject.isHealthBar !== true })}
                                    className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${selectedObject.isHealthBar ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                                >
                                    {selectedObject.isHealthBar ? 'SÍ (REPRESENTA HP DEL OBJ)' : 'NO (TEXTO / BOTÓN COMÚN)'}
                                </button>
                            </PropertyRow>

                            {selectedObject.isHealthBar && (
                                <PropertyRow label="Seguir Objeto (HP)">
                                    <input 
                                        type="text"
                                        list="game-objects-datalist"
                                        value={selectedObject.healthBarTarget || ''}
                                        onChange={e => handleUpdate({ healthBarTarget: e.target.value })}
                                        className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[11px] text-indigo-300 font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-all font-mono"
                                        placeholder="ej. Jugador TopDown"
                                    />
                                    <datalist id="game-objects-datalist">
                                        <option value="Jugador TopDown" />
                                        <option value="Jugador 2D" />
                                        {projectData.scenes?.flatMap(s => s.gameObjects || []).map(o => o.name).filter((value, index, self) => self.indexOf(value) === index).map(name => (
                                            <option key={name} value={name} />
                                        ))}
                                    </datalist>
                                </PropertyRow>
                            )}

                            <PropertyRow label="Texto UI">
                                <CompactInput 
                                    value={selectedObject.text || ''} 
                                    onChange={v => handleUpdate({ text: v as string })} 
                                    placeholder="ej. HP / SCORE: {score}"
                                />
                            </PropertyRow>

                            <PropertyRow label="Mapear Imágenes">
                                <div className="flex flex-col gap-1 w-full">
                                    <textarea 
                                        value={selectedObject.characterImageMapping || ''} 
                                        onChange={e => handleUpdate({ characterImageMapping: e.target.value })}
                                        placeholder="ej. 1=url_imagen&#10;2=url_imagen&#10;o caracteres: A=url_A"
                                        className="w-full bg-[#1a1a1a] border border-[#2b2b2b] rounded p-1 text-[10px] text-indigo-300 focus:outline-none font-mono h-16 resize-none"
                                    />
                                    <span className="text-[8px] text-gray-500 leading-tight">Usa un par 'carácter=URL' por línea para personalizar texto o números con tus propias imágenes.</span>
                                </div>
                            </PropertyRow>

                            <PropertyRow label="Mapear Botón Táctil">
                                <select 
                                    value={selectedObject.controlAction || 'none'} 
                                    onChange={e => handleUpdate({ controlAction: e.target.value as any })}
                                    className="w-full bg-[#1a1a1a] border border-[#2b2b2b] rounded px-1.5 py-1 text-[10px] text-gray-200 focus:outline-none font-sans"
                                >
                                    <option value="none">Ninguno (Sólo de adorno / visual)</option>
                                    <option value="moveLeft">Mover Izquierda (🎮)</option>
                                    <option value="moveRight">Mover Derecha (🎮)</option>
                                    <option value="moveUp">Mover Arriba (RPG 🎮)</option>
                                    <option value="moveDown">Mover Abajo (RPG 🎮)</option>
                                    <option value="jump">Saltar / Subir (🎮)</option>
                                    <option value="run">Correr (Shift 🎮)</option>
                                    <option value="attack">Atacar (Atajo X/Golpe 🎮)</option>
                                </select>
                            </PropertyRow>

                            <PropertyRow label="Capa de UI">
                                <div className="space-y-1.5 py-0.5">
                                    <select
                                        data-testid="object-ui-layer-select"
                                        value={selectedObject.uiLayer || ''}
                                        onChange={e => handleUpdate({ uiLayer: e.target.value || undefined })}
                                        className="w-full bg-[#0d0f15] border border-white/[0.08] rounded-md px-2 py-1 text-[11px] text-cyan-300 font-semibold focus:outline-none cursor-pointer"
                                    >
                                        <option value="">Siempre visible (Sin capa)</option>
                                        {(activeScene?.uiLayers || []).map((layer: UILayerConfig) => (
                                            <option key={layer.id} value={layer.name}>
                                                {layer.name} ({layer.visible !== false ? 'Visible' : 'Escondida'})
                                            </option>
                                        ))}
                                    </select>
                                    <div className="flex gap-1">
                                        <input
                                            type="text"
                                            value={quickObjUiLayerName}
                                            onChange={e => setQuickObjUiLayerName(e.target.value)}
                                            placeholder="Nueva capa (ej. Pausa)..."
                                            className="flex-1 bg-[#0d0f15] border border-white/[0.08] rounded-md px-2 py-1 text-[10px] text-gray-100 focus:outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const clean = quickObjUiLayerName.trim();
                                                if (!clean || !activeScene) return;
                                                const cur = activeScene.uiLayers || [];
                                                const exists = cur.some(l => l.name.trim().toLowerCase() === clean.toLowerCase());
                                                if (!exists) {
                                                    const newLayer: UILayerConfig = {
                                                        id: `uilayer_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                                                        name: clean,
                                                        visible: true,
                                                    };
                                                    const nextScenes = projectData.scenes.map(s =>
                                                        s.id === activeScene.id
                                                            ? {
                                                                ...s,
                                                                uiLayers: [...cur, newLayer],
                                                                gameObjects: s.gameObjects.map(o =>
                                                                    o.id === selectedObject.id ? { ...o, uiLayer: clean } : o
                                                                ),
                                                              }
                                                            : s
                                                    );
                                                    onUpdateProjectData({ scenes: nextScenes });
                                                } else {
                                                    const matched = cur.find(l => l.name.trim().toLowerCase() === clean.toLowerCase());
                                                    handleUpdate({ uiLayer: matched?.name || clean });
                                                }
                                                setQuickObjUiLayerName('');
                                            }}
                                            className="px-2 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                                        >
                                            + Capa
                                        </button>
                                    </div>
                                </div>
                            </PropertyRow>
                        </>
                    )}
                </div>
            )}

            {/* Collision */}
            <SectionHeader 
                title="Colisión" 
                icon={<Shield size={14} />} 
                isOpen={openSections.has('collision')}
                onToggle={() => toggleSection('collision')}
            />
            {openSections.has('collision') && (
                <div className="bg-[#1a1a1a]/40 pb-1">
                    <PropertyRow label="Habilitada">
                        <button 
                            onClick={() => handleUpdate({ isTouchable: selectedObject.isTouchable !== false ? false : true })}
                            className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${selectedObject.isTouchable !== false ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                        >
                            {selectedObject.isTouchable !== false ? 'ACTIVO' : 'INACTIVO'}
                        </button>
                    </PropertyRow>
                    <PropertyRow label="Arrastrable">
                        <button 
                            onClick={() => handleUpdate({ isDraggable: selectedObject.isDraggable !== true })}
                            className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${selectedObject.isDraggable ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                        >
                            {selectedObject.isDraggable ? 'SÍ (ACTIVO)' : 'NO'}
                        </button>
                    </PropertyRow>
                    {selectedObject.isDraggable && (
                        <>
                            <PropertyRow label="Bloqueo Ejes">
                                <div className="flex gap-2 py-1">
                                    <button 
                                        onClick={() => handleUpdate({ dragXLocked: !selectedObject.dragXLocked })}
                                        className={`flex-1 py-1 text-[9px] font-bold rounded border transition-all ${selectedObject.dragXLocked ? 'bg-red-900/40 border-red-500/30 text-red-300' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                                    >
                                        BLOQUEAR X
                                    </button>
                                    <button 
                                        onClick={() => handleUpdate({ dragYLocked: !selectedObject.dragYLocked })}
                                        className={`flex-1 py-1 text-[9px] font-bold rounded border transition-all ${selectedObject.dragYLocked ? 'bg-red-900/40 border-red-500/30 text-red-300' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                                    >
                                        BLOQUEAR Y
                                    </button>
                                </div>
                            </PropertyRow>
                            <PropertyRow label="Límites X">
                                <div className="flex gap-2 py-1">
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[9px] text-gray-500">Mín</span>
                                        <input 
                                            type="number" 
                                            value={selectedObject.dragMinX ?? ''} 
                                            onChange={e => handleUpdate({ dragMinX: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                            placeholder="Libre"
                                            className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                        />
                                    </div>
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[9px] text-gray-500">Máx</span>
                                        <input 
                                            type="number" 
                                            value={selectedObject.dragMaxX ?? ''} 
                                            onChange={e => handleUpdate({ dragMaxX: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                            placeholder="Libre"
                                            className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                        />
                                    </div>
                                </div>
                            </PropertyRow>
                            <PropertyRow label="Límites Y">
                                <div className="flex gap-2 py-1">
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[9px] text-gray-500">Mín</span>
                                        <input 
                                            type="number" 
                                            value={selectedObject.dragMinY ?? ''} 
                                            onChange={e => handleUpdate({ dragMinY: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                            placeholder="Libre"
                                            className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                        />
                                    </div>
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[9px] text-gray-500">Máx</span>
                                        <input 
                                            type="number" 
                                            value={selectedObject.dragMaxY ?? ''} 
                                            onChange={e => handleUpdate({ dragMaxY: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                            placeholder="Libre"
                                            className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                        />
                                    </div>
                                </div>
                            </PropertyRow>
                            <PropertyRow label="Al Soltar">
                                <div className="grid grid-cols-3 gap-1 py-1">
                                    <button 
                                        onClick={() => handleUpdate({ dragDropBehavior: 'fixed' })}
                                        className={`py-1 px-1 text-[8px] font-bold rounded border transition-all text-center leading-tight ${(!selectedObject.dragDropBehavior || selectedObject.dragDropBehavior === 'fixed') ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                                    >
                                        FIJO (LIBRE)
                                    </button>
                                    <button 
                                        onClick={() => handleUpdate({ dragDropBehavior: 'return' })}
                                        className={`py-1 px-1 text-[8px] font-bold rounded border transition-all text-center leading-tight ${selectedObject.dragDropBehavior === 'return' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                                    >
                                        ORIGEN
                                    </button>
                                    <button 
                                        onClick={() => handleUpdate({ dragDropBehavior: 'random' })}
                                        className={`py-1 px-1 text-[8px] font-bold rounded border transition-all text-center leading-tight ${selectedObject.dragDropBehavior === 'random' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                                    >
                                        ALEATORIO
                                    </button>
                                </div>
                            </PropertyRow>
                            {selectedObject.dragDropBehavior === 'random' && (
                                <>
                                    <PropertyRow label="Rango Aleatorio X">
                                        <div className="flex gap-2 py-1">
                                            <div className="flex items-center gap-1 flex-1">
                                                <span className="text-[9px] text-gray-500">Mín</span>
                                                <input 
                                                    type="number" 
                                                    value={selectedObject.dragRandomMinX ?? ''} 
                                                    onChange={e => handleUpdate({ dragRandomMinX: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                                    placeholder="50"
                                                    className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                                />
                                            </div>
                                            <div className="flex items-center gap-1 flex-1">
                                                <span className="text-[9px] text-gray-500">Máx</span>
                                                <input 
                                                    type="number" 
                                                    value={selectedObject.dragRandomMaxX ?? ''} 
                                                    onChange={e => handleUpdate({ dragRandomMaxX: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                                    placeholder="Escena"
                                                    className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                                />
                                            </div>
                                        </div>
                                    </PropertyRow>
                                    <PropertyRow label="Rango Aleatorio Y">
                                        <div className="flex gap-2 py-1">
                                            <div className="flex items-center gap-1 flex-1">
                                                <span className="text-[9px] text-gray-500">Mín</span>
                                                <input 
                                                    type="number" 
                                                    value={selectedObject.dragRandomMinY ?? ''} 
                                                    onChange={e => handleUpdate({ dragRandomMinY: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                                    placeholder="50"
                                                    className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                                />
                                            </div>
                                            <div className="flex items-center gap-1 flex-1">
                                                <span className="text-[9px] text-gray-500">Máx</span>
                                                <input 
                                                    type="number" 
                                                    value={selectedObject.dragRandomMaxY ?? ''} 
                                                    onChange={e => handleUpdate({ dragRandomMaxY: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
                                                    placeholder="Escena"
                                                    className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none transition-all"
                                                />
                                            </div>
                                        </div>
                                    </PropertyRow>
                                </>
                            )}
                        </>
                    )}
                    <PropertyRow label="Obstáculo Sólido">
                        <button 
                            onClick={() => {
                                const currentBehaviors = selectedObject.behaviors || [];
                                const isSolid = currentBehaviors.some(b => b.name === 'Solid');
                                if (isSolid) {
                                    handleUpdate({ behaviors: currentBehaviors.filter(b => b.name !== 'Solid') });
                                } else {
                                    handleUpdate({ behaviors: [...currentBehaviors, { name: 'Solid', properties: {} }] });
                                }
                            }}
                            className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${selectedObject.behaviors?.some(b => b.name === 'Solid') ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                        >
                            {selectedObject.behaviors?.some(b => b.name === 'Solid') ? 'SÍ' : 'NO'}
                        </button>
                    </PropertyRow>
                    <PropertyRow label="Caja Personalizada">
                        <button 
                            onClick={() => {
                                const useCustom = !selectedObject.useCustomCollision;
                                const collisionData = useCustom 
                                    ? (selectedObject.collision || { width: selectedObject.width, height: selectedObject.height, offsetX: 0, offsetY: 0 })
                                    : selectedObject.collision;
                                handleUpdate({ useCustomCollision: useCustom, collision: collisionData });
                            }}
                            className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border border-[#333333] transition-all bg-[#2a2a2a] text-gray-300 ${selectedObject.useCustomCollision ? 'text-indigo-400 bg-indigo-400/10 border-indigo-500/20' : ''}`}
                        >
                            {selectedObject.useCustomCollision ? "PERSONALIZADA" : "BÁSICA"}
                        </button>
                    </PropertyRow>
                    {selectedObject.useCustomCollision && selectedObject.collision && (
                        <>
                            <PropertyRow label="Tamaño Box">
                                <div className="flex gap-2 py-1">
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[10px] text-gray-500">W</span>
                                        <CompactInput type="number" value={selectedObject.collision.width} onChange={val => handleUpdate({ collision: { ...selectedObject.collision!, width: val as number } })} />
                                    </div>
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[10px] text-gray-500">H</span>
                                        <CompactInput type="number" value={selectedObject.collision.height} onChange={val => handleUpdate({ collision: { ...selectedObject.collision!, height: val as number } })} />
                                    </div>
                                </div>
                            </PropertyRow>
                            <PropertyRow label="Offset">
                                <div className="flex gap-2 py-1">
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[10px] text-gray-500">X</span>
                                        <CompactInput type="number" value={selectedObject.collision.offsetX} onChange={val => handleUpdate({ collision: { ...selectedObject.collision!, offsetX: val as number } })} />
                                    </div>
                                    <div className="flex items-center gap-1 flex-1">
                                        <span className="text-[10px] text-gray-500">Y</span>
                                        <CompactInput type="number" value={selectedObject.collision.offsetY} onChange={val => handleUpdate({ collision: { ...selectedObject.collision!, offsetY: val as number } })} />
                                    </div>
                                </div>
                            </PropertyRow>
                            <PropertyRow label="Fixed ColRotate">
                                <button
                                    onClick={() => {
                                        const cur = !!(selectedObject.collision?.fixedColRotate ?? selectedObject.fixedColRotate);
                                        const nextVal = !cur;
                                        handleUpdate({
                                            fixedColRotate: nextVal,
                                            collision: { ...selectedObject.collision!, fixedColRotate: nextVal }
                                        });
                                    }}
                                    className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${
                                        (selectedObject.collision?.fixedColRotate ?? selectedObject.fixedColRotate)
                                            ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400 font-extrabold'
                                            : 'bg-[#2a2a2a] border-[#333333] text-gray-400 hover:text-gray-200'
                                    }`}
                                    title="Activa rotación física fija / rampa para que la colisión funcione como rampa inclinada y no como plataforma plana"
                                >
                                    {(selectedObject.collision?.fixedColRotate ?? selectedObject.fixedColRotate) ? '✓ RAMPA ACTIVA (ON)' : 'PLANO NORMAL (OFF)'}
                                </button>
                            </PropertyRow>
                        </>
                    )}
                </div>
            )}

            {/* Tilemap Properties */}
            {selectedObject.behaviors?.some(b => b.name === 'Tilemap') && (
                <>
                    <SectionHeader 
                        title="Configuración Tilemap" 
                        icon={<Grid size={14} />} 
                        isOpen={openSections.has('tilemap')}
                        onToggle={() => toggleSection('tilemap')}
                    />
                    {openSections.has('tilemap') && (() => {
                        const tilemapBehavior = selectedObject.behaviors?.find(b => b.name === 'Tilemap');
                        if (!tilemapBehavior) return null;
                        const { tileSize = 32, collisionData = '' } = tilemapBehavior.properties || {};
                        const rows = String(collisionData).split('\n');
                        const curRowsCount = rows.length;
                        const curColsCount = rows[0]?.length || 0;

                        const handleTileSizeChange = (newSize: number) => {
                            if (newSize < 4) return;
                            const newBehaviors = selectedObject.behaviors?.map(b => b.name === 'Tilemap' ? {
                                ...b,
                                properties: { ...b.properties, tileSize: newSize }
                            } : b) || [];
                            handleUpdate({ behaviors: newBehaviors });
                        };

                        const handleResizeGrid = (newCols: number, newRows: number) => {
                            if (newCols < 1 || newRows < 1) return;
                            
                            const lines = String(collisionData).split('\n');
                            const grid: string[] = [];
                            
                            for (let y = 0; y < newRows; y++) {
                                let lineStr = lines[y] ?? '';
                                if (lineStr.length < newCols) {
                                    lineStr = lineStr.padEnd(newCols, '0');
                                } else if (lineStr.length > newCols) {
                                    lineStr = lineStr.substring(0, newCols);
                                }
                                grid.push(lineStr);
                            }
                            
                            const newCollisionData = grid.join('\n');
                            const newBehaviors = selectedObject.behaviors?.map(b => b.name === 'Tilemap' ? {
                                ...b,
                                properties: { ...b.properties, collisionData: newCollisionData }
                            } : b) || [];
                            
                            // Also adjust object width/height to match new grid size * tileSize
                            handleUpdate({ 
                                behaviors: newBehaviors,
                                width: newCols * tileSize,
                                height: newRows * tileSize
                            });
                        };

                        return (
                            <div className="bg-[#1a1a1a]/40 pb-2 space-y-1">
                                <PropertyRow label="Tamaño Tile">
                                    <CompactInput 
                                        type="number" 
                                        value={tileSize} 
                                        onChange={val => handleTileSizeChange(val as number)} 
                                    />
                                </PropertyRow>
                                <PropertyRow label="Columnas (Ancho)">
                                    <CompactInput 
                                        type="number" 
                                        value={curColsCount} 
                                        onChange={val => handleResizeGrid(val as number, curRowsCount)} 
                                    />
                                </PropertyRow>
                                <PropertyRow label="Filas (Alto)">
                                    <CompactInput 
                                        type="number" 
                                        value={curRowsCount} 
                                        onChange={val => handleResizeGrid(curColsCount, val as number)} 
                                    />
                                </PropertyRow>
                                <div className="px-3 py-2 text-[10px] text-gray-500 italic leading-relaxed">
                                    💡 ¡Activa el <b>Pincel Tilemap</b> en la barra de herramientas inferior para dibujar bloques con el ratón directamente sobre la rejilla!
                                </div>
                            </div>
                        );
                    })()}
                </>
            )}

            {/* Logic */}
            <SectionHeader 
                title="Lógica & Comportamientos" 
                icon={<Cpu size={14} />} 
                isOpen={openSections.has('logic')}
                onToggle={() => toggleSection('logic')}
                action={
                    !isAddingBehavior && (
                        <button 
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsAddingBehavior(true);
                            }}
                            className="p-1 hover:bg-white/10 rounded text-indigo-400"
                            title="Añadir Comportamiento"
                        >
                            <Plus size={14} />
                        </button>
                    )
                }
            />
            {openSections.has('logic') && (
                <div className="bg-[#1a1a1a]/40 p-3 space-y-3">
                    {isAddingBehavior ? (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between border-b border-[#333333] pb-1.5 mb-2">
                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Añadir Comportamiento</span>
                                <button 
                                    onClick={() => setIsAddingBehavior(false)}
                                    className="text-[9px] font-bold text-indigo-400 hover:text-white uppercase transition-colors"
                                >
                                    Cerrar
                                </button>
                            </div>
                            
                            {(() => {
                                const objectBehaviors = selectedObject.behaviors || [];
                                const unaddedBehaviors = availableBehaviors.filter(bDef => !objectBehaviors.some(ob => ob.name === bDef.name));
                                
                                if (unaddedBehaviors.length === 0) {
                                    return (
                                        <div className="text-[10px] text-gray-500 italic text-center py-4 bg-[#151515] rounded border border-dashed border-[#333333]">
                                            Ya tienes todos los comportamientos posibles activos.
                                        </div>
                                    );
                                }
                                
                                return (
                                    <div className="space-y-1.5 max-h-[220px] overflow-y-auto custom-scrollbar pr-1">
                                        {unaddedBehaviors.map(bDef => {
                                            const key = getBehaviorKey(bDef.name);
                                            const labelStr = t(`behavior.${key}`) || bDef.name;
                                            return (
                                                <button
                                                    key={bDef.name}
                                                    onClick={() => {
                                                        const newBehaviors = [
                                                            ...objectBehaviors,
                                                            { name: bDef.name, properties: { ...bDef.defaultProperties } }
                                                        ];
                                                        handleUpdate({ behaviors: newBehaviors });
                                                        setIsAddingBehavior(false);
                                                    }}
                                                    className="w-full text-left p-2.5 bg-[#202020] border border-[#333333] hover:border-indigo-500 rounded flex flex-col hover:bg-indigo-950/20 transition-all cursor-pointer group"
                                                >
                                                    <span className="font-bold text-[10px] uppercase tracking-wider text-gray-200 group-hover:text-indigo-400 flex items-center gap-1.5">
                                                        <Zap size={11} className="text-indigo-400" />
                                                        {labelStr}
                                                    </span>
                                                    <span className="text-[9px] text-gray-500 mt-1 leading-normal font-sans">
                                                        {bDef.description}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                );
                            })()}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <button 
                                onClick={() => setIsAddingBehavior(true)}
                                className="w-full py-2 bg-indigo-600/10 border border-indigo-500/20 text-indigo-400 rounded text-[10px] font-bold uppercase hover:bg-indigo-600 hover:text-white transition-all tracking-wider shadow-sm flex items-center justify-center gap-1.5"
                            >
                                <Plus size={12} /> Añadir Comportamiento
                            </button>
                            
                            {/* List of active behaviors */}
                            {(() => {
                                const objectBehaviors = selectedObject.behaviors || [];
                                if (objectBehaviors.length === 0) {
                                    return (
                                        <div className="flex flex-col items-center justify-center py-6 border border-dashed border-[#333333] rounded bg-[#181818]">
                                            <Cpu size={20} className="text-gray-700 mb-2" />
                                            <span className="text-[10px] text-gray-600 font-medium uppercase tracking-widest">Sin Comportamientos</span>
                                        </div>
                                    );
                                }
                                
                                return (
                                    <div className="space-y-2">
                                        {objectBehaviors.map(behavior => {
                                            const bKey = getBehaviorKey(behavior.name);
                                            const bLabel = t(`behavior.${bKey}`) || behavior.name;
                                            const isExpanded = expandedBehaviors.has(behavior.name);
                                            const bDef = availableBehaviors.find(b => b.name === behavior.name);
                                            const propertiesKeys = Array.from(new Set([
                                                ...Object.keys(behavior.properties || {}),
                                                ...Object.keys(bDef?.defaultProperties || {})
                                            ]));
                                            
                                            return (
                                                <div key={behavior.name} className="border border-[#333333] rounded bg-[#1c1c1c]/40 overflow-hidden">
                                                    <div 
                                                        onClick={() => toggleBehaviorExpand(behavior.name)}
                                                        className="flex items-center justify-between p-2 bg-[#202020] hover:bg-[#252525] cursor-pointer transition-colors"
                                                    >
                                                        <div className="flex items-center gap-1.5 min-w-0">
                                                            {isExpanded ? <ChevronDown size={12} className="text-gray-400" /> : <ChevronRight size={12} className="text-gray-400" />}
                                                            <Zap size={10} className="text-indigo-400 shrink-0" />
                                                            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-200 truncate">{bLabel}</span>
                                                        </div>
                                                        <button 
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                const newBehaviors = objectBehaviors.filter(b => b.name !== behavior.name);
                                                                handleUpdate({ behaviors: newBehaviors });
                                                            }}
                                                            className="p-1 text-red-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                                                            title="Eliminar comportamiento"
                                                        >
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                    
                                                    {isExpanded && (
                                                        <div className="p-2 border-t border-[#1c1c1c] bg-[#141414]/60 space-y-2.5">
                                                            {propertiesKeys.length === 0 ? (
                                                                <div className="text-[9px] text-gray-500 italic p-1">No tiene propiedades ajustables.</div>
                                                            ) : (
                                                                propertiesKeys.map(propKey => {
                                                                    const val = behavior.properties[propKey];
                                                                    const isAnimSelectKey = ['idleAnimId', 'runAnimId', 'jumpAnimId', 'fallAnimId', 'attackAnimId'].includes(propKey);
                                                                    const isPlayerNumKey = propKey === 'playerNumber';
                                                                    const isMovementTypeKey = propKey === 'movementType';
                                                                    return (
                                                                        <PropertyRow key={propKey} label={
                                                                            propKey === 'idleAnimId' ? 'Animación Reposo' : 
                                                                            propKey === 'runAnimId' ? 'Animación Correr' : 
                                                                            propKey === 'jumpAnimId' ? 'Animación Saltar' : 
                                                                            propKey === 'fallAnimId' ? 'Animación Caer' : 
                                                                            propKey === 'attackAnimId' ? 'Animación Atacar' : 
                                                                            propKey === 'playerNumber' ? 'Número Jugador' :
                                                                            propKey === 'movementType' ? 'Tipo Movimiento' :
                                                                            propKey === 'speed' ? 'Velocidad' :
                                                                            propKey === 'jumpForce' ? 'Fuerza de Salto' :
                                                                            propKey === 'gravity' ? 'Gravedad' :
                                                                            propKey
                                                                        }>
                                                                            {isAnimSelectKey ? (
                                                                                <select
                                                                                    value={val ?? ''}
                                                                                    onChange={(e) => handleUpdateBehaviorProperty(behavior.name, propKey, e.target.value)}
                                                                                    className="w-full bg-[#161616] border border-[#2a2a2a] hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[10px] font-semibold text-gray-200 focus:outline-none"
                                                                                >
                                                                                    <option value="">-- Ninguna --</option>
                                                                                    {(projectData?.animations ?? []).length > 0 && (
                                                                                        <optgroup label="Animaciones 2D">
                                                                                            {(projectData?.animations ?? []).map(a => (
                                                                                                <option key={a.id} value={a.id}>{a.name}</option>
                                                                                            ))}
                                                                                        </optgroup>
                                                                                    )}
                                                                                    {(projectData?.poseAnimations ?? []).length > 0 && (
                                                                                        <optgroup label="Poses / Animaciones 3D">
                                                                                            {(projectData?.poseAnimations ?? []).map(pa => (
                                                                                                <option key={pa.id} value={pa.id}>{pa.name}</option>
                                                                                            ))}
                                                                                        </optgroup>
                                                                                    )}
                                                                                </select>
                                                                            ) : propKey === 'mode' && behavior.name === 'FollowCamera3D' ? (
                                                                                <select
                                                                                    value={val ?? 'thirdPerson'}
                                                                                    onChange={(e) => handleUpdateBehaviorProperty(behavior.name, propKey, e.target.value)}
                                                                                    className="w-full bg-[#161616] border border-[#2a2a2a] hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[10px] font-semibold text-gray-200 focus:outline-none"
                                                                                >
                                                                                    <option value="thirdPerson">3ª Persona</option>
                                                                                    <option value="firstPerson">1ª Persona</option>
                                                                                    <option value="isometric">Isométrica</option>
                                                                                    <option value="topDown3D">Cenital 3D</option>
                                                                                    <option value="freeOrbit">Órbita Libre</option>
                                                                                </select>
                                                                            ) : propKey === 'axis' && ['Patrol3D', 'Oscillate3D', 'Rotate3D'].includes(behavior.name) ? (
                                                                                <select
                                                                                    value={val ?? 'y'}
                                                                                    onChange={(e) => handleUpdateBehaviorProperty(behavior.name, propKey, e.target.value)}
                                                                                    className="w-full bg-[#161616] border border-[#2a2a2a] hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[10px] font-semibold text-gray-200 focus:outline-none"
                                                                                >
                                                                                    <option value="x">Eje X</option>
                                                                                    <option value="y">Eje Y</option>
                                                                                    <option value="z">Eje Z</option>
                                                                                </select>
                                                                            ) : isPlayerNumKey ? (
                                                                                <select
                                                                                    value={val ?? 1}
                                                                                    onChange={(e) => handleUpdateBehaviorProperty(behavior.name, propKey, parseInt(e.target.value, 10))}
                                                                                    className="w-full bg-[#161616] border border-[#2a2a2a] hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[10px] font-semibold text-gray-200 focus:outline-none"
                                                                                >
                                                                                    {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (
                                                                                        <option key={n} value={n}>Jugador {n}</option>
                                                                                    ))}
                                                                                </select>
                                                                            ) : isMovementTypeKey ? (
                                                                                <select
                                                                                    value={val ?? 'topdown'}
                                                                                    onChange={(e) => handleUpdateBehaviorProperty(behavior.name, propKey, e.target.value)}
                                                                                    className="w-full bg-[#161616] border border-[#2a2a2a] hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-1 text-[10px] font-semibold text-gray-200 focus:outline-none"
                                                                                >
                                                                                    <option value="topdown">Top-Down RPG</option>
                                                                                    <option value="platformer">Plataformas</option>
                                                                                </select>
                                                                            ) : typeof val === 'boolean' ? (
                                                                                <button 
                                                                                    onClick={() => handleUpdateBehaviorProperty(behavior.name, propKey, !val)}
                                                                                    className={`w-full py-0.5 text-[10px] font-bold rounded border transition-colors ${val ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                                                                                >
                                                                                    {val ? 'SÍ' : 'NO'}
                                                                                </button>
                                                                            ) : (
                                                                                <CompactInput 
                                                                                    type={typeof val === 'number' ? 'number' : 'text'}
                                                                                    value={val ?? ''}
                                                                                    onChange={(newVal) => handleUpdateBehaviorProperty(behavior.name, propKey, typeof val === 'number' ? Number(newVal) : newVal)}
                                                                                />
                                                                            )}
                                                                        </PropertyRow>
                                                                    );
                                                                })
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })()}
                        </div>
                    )}
                </div>
            )}

            {/* Object Variables */}
            <SectionHeader 
                title={t('properties.objectVariables') || 'Variables del Objeto'} 
                icon={<Database size={14} />} 
                isOpen={openSections.has('objectVariables')}
                onToggle={() => toggleSection('objectVariables')}
                action={
                    <button 
                        onClick={(e) => {
                            e.stopPropagation();
                            const currentVars = selectedObject.variables || [];
                            const newVar: Variable = {
                                name: `variable_${currentVars.length + 1}`,
                                value: 0
                            };
                            handleUpdate({ variables: [...currentVars, newVar] });
                        }}
                        className="p-1 hover:bg-white/10 rounded text-indigo-400 font-bold"
                        title={t('properties.addVariable') || 'Añadir Variable'}
                    >
                        <Plus size={14} />
                    </button>
                }
            />
            {openSections.has('objectVariables') && (
                <div className="bg-[#1a1a1a]/40 p-3 space-y-2">
                    {(!selectedObject.variables || selectedObject.variables.length === 0) ? (
                        <div className="text-[10px] text-gray-500 italic text-center py-4 bg-[#151515]/60 rounded border border-dashed border-[#333333]">
                            {t('properties.noVariables') || 'No hay variables de objeto definidas.'}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {(selectedObject.variables || []).map((v, index) => {
                                const handleDelete = () => {
                                    const nextVars = (selectedObject.variables || []).filter((_, i) => i !== index);
                                    handleUpdate({ variables: nextVars });
                                };
                                const handleNameChange = (newName: string) => {
                                    const nextVars = (selectedObject.variables || []).map((item, i) => 
                                        i === index ? { ...item, name: newName } : item
                                    );
                                    handleUpdate({ variables: nextVars });
                                };
                                const handleValueChange = (newVal: string | number) => {
                                    const nextVars = (selectedObject.variables || []).map((item, i) => 
                                        i === index ? { ...item, value: newVal } : item
                                    );
                                    handleUpdate({ variables: nextVars });
                                };

                                return (
                                    <div key={index} className="flex flex-col gap-1.5 p-2 rounded bg-[#1c1c1c]/40 border border-[#333333]">
                                        <div className="flex items-center gap-1.5 justify-between">
                                            <input 
                                                type="text"
                                                value={v.name}
                                                onChange={(e) => handleNameChange(e.target.value)}
                                                className="bg-[#161616] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[10px] font-bold font-mono text-indigo-300 w-2/3 focus:outline-none"
                                                placeholder={t('properties.variableName') || 'Nombre'}
                                            />
                                            <button 
                                                onClick={handleDelete}
                                                className="p-1 text-red-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                                                title="Eliminar variable"
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider pl-1.5 mr-1">Valor</span>
                                            <div className="flex-grow">
                                                <CompactInput 
                                                    type={typeof v.value === 'number' ? 'number' : 'text'}
                                                    value={typeof v.value === 'boolean' ? String(v.value) : (v.value as string | number ?? '')}
                                                    onChange={handleValueChange}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <button 
                        onClick={() => {
                            const currentVars = selectedObject.variables || [];
                            const newVar: Variable = {
                                name: `variable_${currentVars.length + 1}`,
                                value: 0
                            };
                            handleUpdate({ variables: [...currentVars, newVar] });
                        }}
                        className="w-full py-1.5 border border-[#333333] hover:border-indigo-500 rounded text-[10px] uppercase font-bold text-gray-400 hover:text-indigo-400 text-center transition-all bg-[#2a2a2a]/40"
                    >
                        + {t('properties.addVariable') || 'Añadir Variable'}
                    </button>
                </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col">
            {/* Scene */}
            <SectionHeader 
                title="Propiedades Escena" 
                icon={<Grid size={14} />} 
                isOpen={openSections.has('scene')}
                onToggle={() => toggleSection('scene')}
            />
            {openSections.has('scene') && activeScene && (
                <div className="bg-[#1a1a1a]/40 pb-1">
                    <PropertyRow label="Nombre">
                        <CompactInput value={activeScene.name} onChange={val => onUpdateScene({ name: val as string })} />
                    </PropertyRow>
                    <PropertyRow label="Modo Escena">
                        <div className="flex gap-1 py-0.5">
                            <button
                                onClick={() => {
                                    onUpdateScene({ sceneMode: '2d' });
                                    onUpdateProjectData({ defaultDimension: '2d' });
                                }}
                                className={`flex-1 py-1 text-[10px] font-bold rounded border ${activeScene.sceneMode !== '3d' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#262626] border-[#333] text-gray-400'}`}
                            >
                                2D
                            </button>
                            <button
                                onClick={() => {
                                    onUpdateScene({ sceneMode: '3d' });
                                    onUpdateProjectData({ defaultDimension: '3d' });
                                }}
                                className={`flex-1 py-1 text-[10px] font-bold rounded border ${activeScene.sceneMode === '3d' ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-[#262626] border-[#333] text-gray-400'}`}
                            >
                                3D
                            </button>
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Color Fondo">
                        <div className="flex items-center gap-2">
                            <input 
                                type="color" 
                                value={activeScene.backgroundColor} 
                                onChange={e => onUpdateScene({ backgroundColor: e.target.value })}
                                className="w-8 h-5 rounded border border-[#333333] bg-transparent cursor-pointer"
                            />
                            <CompactInput value={activeScene.backgroundColor} onChange={val => onUpdateScene({ backgroundColor: val as string })} />
                        </div>
                    </PropertyRow>
                </div>
            )}

            {/* UI Layers Scene Manager */}
            <SectionHeader
                title={`Capas de UI (${activeScene.uiLayers?.length || 0})`}
                icon={<Layers size={14} className="text-cyan-400" />}
                isOpen={openSections.has('uiLayersScene')}
                onToggle={() => toggleSection('uiLayersScene')}
            />
            {openSections.has('uiLayersScene') && activeScene && (
                <div className="bg-[#1a1a1a]/40 p-2.5 space-y-2 border-b border-white/[0.06]">
                    <div className="flex gap-1.5">
                        <input
                            type="text"
                            data-testid="scene-new-uilayer-input"
                            value={newUiLayerName}
                            onChange={e => setNewUiLayerName(e.target.value)}
                            placeholder="Nueva capa (ej. HUD, Pausa, Tienda)..."
                            className="flex-1 bg-[#0d0f15] border border-white/[0.08] focus:border-cyan-500 rounded-md px-2 py-1 text-[11px] text-gray-100 focus:outline-none"
                        />
                        <button
                            type="button"
                            data-testid="scene-add-uilayer-btn"
                            onClick={() => {
                                const clean = newUiLayerName.trim();
                                if (!clean) return;
                                const cur = activeScene.uiLayers || [];
                                if (cur.some(l => l.name.trim().toLowerCase() === clean.toLowerCase())) {
                                    setNewUiLayerName('');
                                    return;
                                }
                                onUpdateScene({
                                    uiLayers: [
                                        ...cur,
                                        {
                                            id: `uilayer_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                                            name: clean,
                                            visible: true,
                                        },
                                    ],
                                });
                                setNewUiLayerName('');
                            }}
                            className="px-2.5 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold shrink-0 cursor-pointer flex items-center gap-1"
                        >
                            <Plus size={12} />
                            Crear
                        </button>
                    </div>
                    {(activeScene.uiLayers || []).length === 0 ? (
                        <div className="text-[10px] text-gray-500 px-1 py-1">
                            Crea capas de UI para mostrar/esconder menús, HUD o botones en 2D y 3D. Al esconderlas no se pueden tocar.
                        </div>
                    ) : (
                        <div className="space-y-1">
                            {(activeScene.uiLayers || []).map((layer: UILayerConfig) => {
                                const isVis = layer.visible !== false;
                                const objCount = (activeScene.gameObjects || []).filter(
                                    o => o.isUI && (o.uiLayer || '').trim().toLowerCase() === layer.name.trim().toLowerCase()
                                ).length;
                                return (
                                    <div
                                        key={layer.id}
                                        className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border ${
                                            isVis ? 'bg-[#0d0f15] border-cyan-500/30' : 'bg-[#0a0c11] border-white/[0.06] opacity-75'
                                        }`}
                                    >
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className={`w-2 h-2 rounded-full shrink-0 ${isVis ? 'bg-cyan-400' : 'bg-gray-600'}`} />
                                            <span className="text-[11px] font-semibold text-gray-100 truncate">{layer.name}</span>
                                            <span className="text-[9px] font-mono text-gray-500 shrink-0">({objCount})</span>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    onUpdateScene({
                                                        uiLayers: (activeScene.uiLayers || []).map(l => ({
                                                            ...l,
                                                            visible: l.id === layer.id,
                                                        })),
                                                    });
                                                }}
                                                title="Mostrar solo esta capa al iniciar escena"
                                                className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-indigo-600/60 text-[9px] font-bold text-gray-300 hover:text-white cursor-pointer"
                                            >
                                                Solo
                                            </button>
                                            <button
                                                type="button"
                                                data-testid={`scene-uilayer-toggle-${layer.id}`}
                                                onClick={() => {
                                                    onUpdateScene({
                                                        uiLayers: (activeScene.uiLayers || []).map(l =>
                                                            l.id === layer.id ? { ...l, visible: !isVis } : l
                                                        ),
                                                    });
                                                }}
                                                title={isVis ? 'Esconder al iniciar (desactiva toques)' : 'Mostrar al iniciar (permite toques)'}
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold border cursor-pointer ${
                                                    isVis
                                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                                        : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                                }`}
                                            >
                                                {isVis ? <Eye size={10} /> : <EyeOff size={10} />}
                                                <span>{isVis ? 'Visible' : 'Oculta'}</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const updatedScenes = projectData.scenes.map(s => {
                                                        if (s.id !== activeScene.id) return s;
                                                        return {
                                                            ...s,
                                                            uiLayers: (s.uiLayers || []).filter(l => l.id !== layer.id),
                                                            gameObjects: s.gameObjects.map(o =>
                                                                (o.uiLayer || '').trim().toLowerCase() === layer.name.trim().toLowerCase()
                                                                    ? { ...o, uiLayer: undefined }
                                                                    : o
                                                            ),
                                                        };
                                                    });
                                                    onUpdateProjectData({ scenes: updatedScenes });
                                                }}
                                                title="Eliminar capa de UI"
                                                className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                            >
                                                <Trash2 size={11} />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Multiplayer & Player Windows Scene Settings */}
            <SectionHeader
                title="Multijugador y Ventanas (Máx 8)"
                icon={<Users size={14} className="text-cyan-400" />}
                isOpen={openSections.has('multiplayerScene')}
                onToggle={() => toggleSection('multiplayerScene')}
            />
            {openSections.has('multiplayerScene') && activeScene && (() => {
                const playerObjs = (activeScene.gameObjects || []).filter(o => {
                    const mpB = (o.behaviors || []).find(b => b.name === 'MultiplayerTag');
                    const pNum = Number(o.playerNumber || mpB?.properties?.playerNumber || 0);
                    return pNum >= 1 && pNum <= 8;
                });
                const hasMultiObj = playerObjs.some(o => Number(o.playerNumber || o.behaviors?.find(b => b.name === 'MultiplayerTag')?.properties?.playerNumber || 0) >= 2);
                const defaultMaxP = (activeScene.playerWindowsEnabled || hasMultiObj) ? 4 : 1;
                const maxP = Math.max(1, Math.min(8, Number(activeScene.maxPlayers ?? defaultMaxP) || 1));
                return (
                    <div className="bg-[#1a1a1a]/40 pb-2">
                        <PropertyRow label="Máx. Players">
                            <select
                                data-testid="scene-max-players-select"
                                value={maxP}
                                onChange={e => onUpdateScene({ maxPlayers: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })}
                                className="w-full bg-[#0d0f15] border border-white/[0.08] hover:border-white/[0.16] rounded-md px-2 py-1 text-[11px] text-cyan-300 font-semibold focus:outline-none cursor-pointer"
                            >
                                {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (
                                    <option key={n} value={n}>{n} {n === 1 ? 'Player (1P)' : `Players (1-${n})`}</option>
                                ))}
                            </select>
                        </PropertyRow>
                        <PropertyRow label="Ventanas Players">
                            <button
                                type="button"
                                data-testid="scene-player-windows-toggle"
                                onClick={() => onUpdateScene({ playerWindowsEnabled: !activeScene.playerWindowsEnabled })}
                                className={`w-full py-1 text-[10px] font-bold rounded border transition-colors cursor-pointer ${
                                    activeScene.playerWindowsEnabled
                                        ? 'bg-cyan-600 border-cyan-500 text-white'
                                        : 'bg-[#2a2a2a] border-[#333333] text-gray-400'
                                }`}
                                title="Al reproducir o exportar solo muestra a los jugadores que hayan entrado y divide la pantalla en ventanas"
                            >
                                {activeScene.playerWindowsEnabled ? 'ACTIVO (Solo jugadores dentro)' : 'DESACTIVADO'}
                            </button>
                        </PropertyRow>
                        <PropertyRow label="Conexión Online">
                            <button
                                type="button"
                                data-testid="scene-online-mp-toggle"
                                onClick={() => {
                                    const nextOnline = !activeScene.onlineMultiplayerEnabled;
                                    onUpdateScene({
                                        onlineMultiplayerEnabled: nextOnline,
                                        ...(nextOnline ? { playerWindowsEnabled: false } : {}),
                                        ...(nextOnline && maxP < 2 ? { maxPlayers: 4 } : {}),
                                        ...(nextOnline && !activeScene.onlineRoomId ? { onlineRoomId: `sala_${activeScene.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || '1'}` } : {}),
                                    });
                                }}
                                className={`w-full py-1 text-[10px] font-bold rounded border transition-colors cursor-pointer ${
                                    activeScene.onlineMultiplayerEnabled
                                        ? 'bg-emerald-600 border-emerald-500 text-white'
                                        : 'bg-[#2a2a2a] border-[#333333] text-gray-400'
                                }`}
                                title="Sincroniza 2, 3 o 4 ventanas abiertas del juego exportado en la misma escena sin lag"
                            >
                                {activeScene.onlineMultiplayerEnabled ? 'ACTIVO (2–8 Ventanas Online)' : 'DESACTIVADO (Local)'}
                            </button>
                        </PropertyRow>
                        {activeScene.onlineMultiplayerEnabled && (
                            <PropertyRow label="ID de Sala">
                                <CompactInput
                                    value={activeScene.onlineRoomId || ''}
                                    onChange={val => onUpdateScene({ onlineRoomId: String(val) })}
                                    placeholder="ej. sala_principal"
                                />
                            </PropertyRow>
                        )}
                        {activeScene.playerWindowsEnabled && (
                            <PropertyRow label="Disposición">
                                <select
                                    value={activeScene.playerWindowLayout || 'auto'}
                                    onChange={e => onUpdateScene({ playerWindowLayout: e.target.value as 'auto' | 'split' | 'grid' })}
                                    className="w-full bg-[#0d0f15] border border-white/[0.08] rounded-md px-2 py-1 text-[11px] text-gray-200 focus:outline-none cursor-pointer"
                                >
                                    <option value="auto">Automática (2..8 Ventanas)</option>
                                    <option value="split">División (Lado a lado)</option>
                                    <option value="grid">Cuadrícula (2x2 / 4x2)</option>
                                </select>
                            </PropertyRow>
                        )}
                        <PropertyRow label="Selector al Entrar">
                            <button
                                type="button"
                                data-testid="scene-player-select-toggle"
                                onClick={() => onUpdateScene({ playerJoinSelectEnabled: !activeScene.playerJoinSelectEnabled })}
                                className={`w-full py-1 text-[10px] font-bold rounded border transition-colors cursor-pointer ${
                                    activeScene.playerJoinSelectEnabled
                                        ? 'bg-indigo-600 border-indigo-500 text-white'
                                        : 'bg-[#2a2a2a] border-[#333333] text-gray-400'
                                }`}
                                title="Al entrar Player 1 o un slot aparece una pantallita dentro de su ventana separada para elegir tipo de player"
                            >
                                {activeScene.playerJoinSelectEnabled ? 'ACTIVO (En ventana separada)' : 'DESACTIVADO'}
                            </button>
                        </PropertyRow>
                        {!activeScene.playerWindowsEnabled && activeScene.playerJoinSelectEnabled && (
                            <div className="px-3 py-1 text-[10px] text-amber-300/90">
                                En exportación el selector solo aparece al activar Ventanas Players.
                            </div>
                        )}
                        <div className="px-3 pt-1.5 text-[10px] text-gray-400 flex items-center justify-between">
                            <span>Players asignados en escena:</span>
                            <span className="font-mono text-cyan-300 tabular-nums">{playerObjs.length} / {maxP}</span>
                        </div>
                    </div>
                );
            })()}

            {/* Equipos del Juego (Alianzas / Invencible) */}
            <SectionHeader
                title="Equipos del Juego"
                icon={<Shield size={14} className="text-amber-400" />}
                isOpen={openSections.has('projectTeams')}
                onToggle={() => toggleSection('projectTeams')}
            />
            {openSections.has('projectTeams') && (() => {
                const effectiveTeams = (projectData.teams && projectData.teams.length > 0)
                    ? projectData.teams
                    : DEFAULT_INSPECTOR_TEAMS;

                const saveTeams = (next: TeamConfig[]) => {
                    onUpdateProjectData({ teams: next });
                };

                const updateTeamItem = (teamId: string, patch: Partial<TeamConfig>) => {
                    saveTeams(effectiveTeams.map(tm => tm.id === teamId ? { ...tm, ...patch } : tm));
                };

                const addProjectTeam = () => {
                    const cleanName = newTeamName.trim() || `Equipo ${effectiveTeams.length + 1}`;
                    const created: TeamConfig = {
                        id: `team_${Date.now()}`,
                        name: cleanName,
                        role: newTeamRole,
                        color: newTeamColor,
                        invincible: newTeamRole === 'invincible' ? true : newTeamInvincible,
                        contactDamage: Number(newTeamContactDamage) || 0,
                        destroyOnEnemyHit: newTeamRole === 'invincible' ? true : newTeamDestroyEnemy,
                        friendlyFire: false,
                    };
                    saveTeams([...effectiveTeams, created]);
                    setNewTeamName('');
                };

                return (
                    <div className="bg-[#1a1a1a]/40 p-2.5 space-y-2 border-b border-white/[0.06]">
                        {effectiveTeams.map(tm => (
                            <div key={tm.id} className="p-2 rounded-lg bg-[#14161f] border border-white/[0.07] space-y-1.5">
                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="color"
                                        value={tm.color || '#22d3ee'}
                                        onChange={e => updateTeamItem(tm.id, { color: e.target.value })}
                                        className="w-5 h-5 rounded bg-transparent border border-white/15 cursor-pointer shrink-0"
                                    />
                                    <input
                                        type="text"
                                        value={tm.name}
                                        onChange={e => updateTeamItem(tm.id, { name: e.target.value })}
                                        className="flex-1 min-w-0 bg-[#0d0f15] border border-white/[0.08] rounded px-1.5 py-0.5 text-[11px] font-semibold text-white focus:outline-none focus:border-amber-400"
                                    />
                                    <select
                                        value={tm.role}
                                        onChange={e => {
                                            const role = e.target.value as TeamRole;
                                            updateTeamItem(tm.id, {
                                                role,
                                                ...(role === 'invincible' ? { invincible: true, destroyOnEnemyHit: true } : {}),
                                            });
                                        }}
                                        className="bg-[#0d0f15] border border-white/[0.08] rounded px-1 py-0.5 text-[10px] text-amber-200 focus:outline-none"
                                    >
                                        <option value="player">Controlador</option>
                                        <option value="enemy">Enemigo</option>
                                        <option value="invincible">Invencible</option>
                                        <option value="ally">Aliado</option>
                                        <option value="neutral">Neutral</option>
                                        <option value="custom">Custom</option>
                                    </select>
                                    {effectiveTeams.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => saveTeams(effectiveTeams.filter(x => x.id !== tm.id))}
                                            className="p-1 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded cursor-pointer"
                                            title="Eliminar equipo"
                                        >
                                            <Trash2 size={11} />
                                        </button>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] text-gray-300 pt-0.5">
                                    <label className="flex items-center gap-1 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={tm.invincible === true || tm.role === 'invincible'}
                                            onChange={e => updateTeamItem(tm.id, { invincible: e.target.checked })}
                                            className="accent-amber-400"
                                        />
                                        <span>Invencible</span>
                                    </label>
                                    <label className="flex items-center gap-1 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={tm.destroyOnEnemyHit === true}
                                            onChange={e => updateTeamItem(tm.id, { destroyOnEnemyHit: e.target.checked })}
                                            className="accent-amber-400"
                                        />
                                        <span>Derrota enemigos</span>
                                    </label>
                                    <label className="flex items-center gap-1">
                                        <span>Daño:</span>
                                        <input
                                            type="number"
                                            min="0"
                                            value={tm.contactDamage ?? 0}
                                            onChange={e => updateTeamItem(tm.id, { contactDamage: Math.max(0, Number(e.target.value) || 0) })}
                                            className="w-11 bg-[#0d0f15] border border-white/[0.1] rounded px-1 py-0.5 text-[10px] text-right text-white"
                                        />
                                    </label>
                                </div>
                            </div>
                        ))}

                        <div className="p-2 rounded-lg bg-[#11131b] border border-dashed border-amber-500/30 space-y-1.5">
                            <div className="text-[10px] font-bold text-amber-300">+ Crear Nuevo Equipo</div>
                            <div className="flex gap-1.5">
                                <input
                                    type="text"
                                    placeholder="Nombre (ej: Escudo, Jefe...)"
                                    value={newTeamName}
                                    onChange={e => setNewTeamName(e.target.value)}
                                    className="flex-1 bg-[#0d0f15] border border-white/[0.08] rounded px-2 py-1 text-[10px] text-white focus:outline-none focus:border-amber-400"
                                />
                                <input
                                    type="color"
                                    value={newTeamColor}
                                    onChange={e => setNewTeamColor(e.target.value)}
                                    className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                                />
                            </div>
                            <div className="flex gap-1.5">
                                <select
                                    value={newTeamRole}
                                    onChange={e => {
                                        const role = e.target.value as TeamRole;
                                        setNewTeamRole(role);
                                        if (role === 'invincible') {
                                            setNewTeamInvincible(true);
                                            setNewTeamDestroyEnemy(true);
                                        } else if (role === 'enemy') {
                                            setNewTeamContactDamage(10);
                                        }
                                    }}
                                    className="flex-1 bg-[#0d0f15] border border-white/[0.08] rounded px-1.5 py-1 text-[10px] text-gray-200 focus:outline-none"
                                >
                                    <option value="player">Controlador / Jugador</option>
                                    <option value="invincible">Invencible</option>
                                    <option value="enemy">Enemigo</option>
                                    <option value="ally">Aliado</option>
                                    <option value="neutral">Neutral</option>
                                    <option value="custom">Personalizado</option>
                                </select>
                                <button
                                    type="button"
                                    onClick={addProjectTeam}
                                    className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded text-[10px] cursor-pointer transition-colors"
                                >
                                    Añadir
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* 3D Scene & Camera Settings */}
            <SectionHeader
                title="Escena y Cámara 3D"
                icon={<Camera size={14} className="text-emerald-400" />}
                isOpen={openSections.has('scene3d')}
                onToggle={() => toggleSection('scene3d')}
            />
            {openSections.has('scene3d') && activeScene && (
                <div className="bg-[#1a1a1a]/40 pb-2">
                    <PropertyRow label="Modo Cámara">
                        <select
                            value={activeScene.camera3DMode || 'thirdPerson'}
                            onChange={e => onUpdateScene({ camera3DMode: e.target.value as any })}
                            className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] rounded px-1.5 py-1 text-[11px] text-emerald-300 font-semibold focus:outline-none"
                        >
                            <option value="thirdPerson">3ª Persona (Seguir)</option>
                            <option value="firstPerson">1ª Persona (FPS)</option>
                            <option value="isometric">Isométrica</option>
                            <option value="topDown3D">Cenital 3D</option>
                            <option value="freeOrbit">Órbita Libre (Dedo/Ratón)</option>
                        </select>
                    </PropertyRow>
                    <PropertyRow label="Objetivo Cám.">
                        <select
                            value={activeScene.camera3DTargetId ?? ''}
                            onChange={e => onUpdateScene({ camera3DTargetId: e.target.value ? Number(e.target.value) : null })}
                            className="w-full bg-[#1a1a1a] border border-transparent hover:border-[#444444] rounded px-1.5 py-1 text-[11px] text-gray-200 focus:outline-none"
                        >
                            <option value="">(Auto: Jugador / FollowCamera)</option>
                            {activeScene.gameObjects.filter(o => !o.isUI).map(o => (
                                <option key={o.id} value={o.id}>{o.name}</option>
                            ))}
                        </select>
                    </PropertyRow>
                    <PropertyRow label="Offset Cám 3D">
                        <div className="flex gap-1 py-1">
                            <CompactInput
                                type="number"
                                value={activeScene.camera3DOffset?.x ?? 0}
                                onChange={v => onUpdateScene({ camera3DOffset: { x: Number(v), y: activeScene.camera3DOffset?.y ?? 5, z: activeScene.camera3DOffset?.z ?? 9 } })}
                            />
                            <CompactInput
                                type="number"
                                value={activeScene.camera3DOffset?.y ?? 5}
                                onChange={v => onUpdateScene({ camera3DOffset: { x: activeScene.camera3DOffset?.x ?? 0, y: Number(v), z: activeScene.camera3DOffset?.z ?? 9 } })}
                            />
                            <CompactInput
                                type="number"
                                value={activeScene.camera3DOffset?.z ?? 9}
                                onChange={v => onUpdateScene({ camera3DOffset: { x: activeScene.camera3DOffset?.x ?? 0, y: activeScene.camera3DOffset?.y ?? 5, z: Number(v) } })}
                            />
                        </div>
                    </PropertyRow>
                    <PropertyRow label="FOV Cámara">
                        <CompactInput
                            type="number"
                            value={activeScene.camera3DFov ?? 60}
                            onChange={v => onUpdateScene({ camera3DFov: Math.max(25, Math.min(120, Number(v) || 60)) })}
                        />
                    </PropertyRow>
                    <PropertyRow label="Mover Cámara 3D">
                        <button
                            type="button"
                            data-testid="scene-cam3d-movement-toggle"
                            onClick={() => onUpdateScene({ camera3DMovementEnabled: activeScene.camera3DMovementEnabled === false })}
                            className={`w-full py-1 text-[10px] font-bold rounded border transition-colors ${activeScene.camera3DMovementEnabled !== false ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                            title="Activa o desactiva que el jugador pueda mover/rotar la cámara 3D libremente (ratón, táctil o mando)"
                        >
                            {activeScene.camera3DMovementEnabled !== false ? 'ACTIVADO (LIBRE)' : 'DESACTIVADO (FIJA)'}
                        </button>
                    </PropertyRow>
                    <PropertyRow label="Stick Der. (Mando Pro)">
                        <button
                            type="button"
                            data-testid="scene-cam3d-rightstick-toggle"
                            onClick={() => onUpdateScene({ camera3DRightStickEnabled: !activeScene.camera3DRightStickEnabled })}
                            className={`w-full py-1 text-[10px] font-bold rounded border transition-colors ${activeScene.camera3DRightStickEnabled ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-400'}`}
                            title="Permite mover la cámara 3D usando el joystick derecho de un Mando Pro / Gamepad"
                        >
                            {activeScene.camera3DRightStickEnabled ? 'ACTIVADO' : 'DESACTIVADO'}
                        </button>
                    </PropertyRow>
                    {activeScene.camera3DRightStickEnabled && activeScene.camera3DMovementEnabled !== false && (
                        <PropertyRow label="Sensib. Stick Der.">
                            <CompactInput
                                type="number"
                                value={activeScene.camera3DRightStickSensitivity ?? 2.4}
                                onChange={v => onUpdateScene({ camera3DRightStickSensitivity: Math.max(0.2, Math.min(10, Number(v) || 2.4)) })}
                            />
                        </PropertyRow>
                    )}
                    <PropertyRow label="Luz Ambiental">
                        <CompactInput
                            type="number"
                            value={activeScene.ambientLightIntensity ?? 0.65}
                            onChange={v => onUpdateScene({ ambientLightIntensity: Math.max(0, Math.min(3, Number(v))) })}
                        />
                    </PropertyRow>
                    <PropertyRow label="Sol (Int/Color)">
                        <div className="flex items-center gap-2 py-1">
                            <CompactInput
                                type="number"
                                value={activeScene.sunLightIntensity ?? 1.4}
                                onChange={v => onUpdateScene({ sunLightIntensity: Math.max(0, Math.min(5, Number(v))) })}
                            />
                            <input
                                type="color"
                                value={activeScene.sunLightColor || '#ffffff'}
                                onChange={e => onUpdateScene({ sunLightColor: e.target.value })}
                                className="w-8 h-5 rounded border border-[#333] bg-transparent cursor-pointer shrink-0"
                            />
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Niebla (Fog)">
                        <button
                            onClick={() => onUpdateScene({ fogEnabled: !activeScene.fogEnabled })}
                            className={`w-full py-1 text-[10px] font-bold rounded border ${activeScene.fogEnabled ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                        >
                            {activeScene.fogEnabled ? 'ACTIVADA' : 'DESACTIVADA'}
                        </button>
                    </PropertyRow>
                    {activeScene.fogEnabled && (
                        <PropertyRow label="Color/Densidad">
                            <div className="flex items-center gap-2 py-1">
                                <input
                                    type="color"
                                    value={activeScene.fogColor || activeScene.backgroundColor || '#111827'}
                                    onChange={e => onUpdateScene({ fogColor: e.target.value })}
                                    className="w-8 h-5 rounded border border-[#333] bg-transparent cursor-pointer shrink-0"
                                />
                                <CompactInput
                                    type="number"
                                    value={activeScene.fogDensity ?? 0.02}
                                    onChange={v => onUpdateScene({ fogDensity: Math.max(0.001, Math.min(0.2, Number(v) || 0.02)) })}
                                />
                            </div>
                        </PropertyRow>
                    )}
                    <PropertyRow label="Skybox (Imagen)">
                        <div className="flex flex-col gap-1.5 py-1">
                            {activeScene.skyboxImageUrl && (
                                <div className="flex items-center gap-2 bg-[#141414] border border-[#333] rounded p-1">
                                    <img src={activeScene.skyboxImageUrl} alt="Skybox" className="w-10 h-6 object-cover rounded shrink-0" />
                                    <span className="text-[10px] text-emerald-300 truncate flex-grow">Skybox activo</span>
                                    <button
                                        type="button"
                                        onClick={() => onUpdateScene({ skyboxImageUrl: undefined })}
                                        className="text-[10px] text-red-400 hover:text-red-300 px-1 font-bold"
                                        title="Quitar skybox"
                                    >
                                        Quitar
                                    </button>
                                </div>
                            )}
                            <div className="flex gap-1 items-center">
                                <select
                                    value={activeScene.skyboxImageUrl || ''}
                                    onChange={e => onUpdateScene({ skyboxImageUrl: e.target.value || undefined })}
                                    className="flex-grow min-w-0 bg-[#1a1a1a] border border-[#333] hover:border-[#444] rounded px-1.5 py-1 text-[10px] text-gray-200 focus:outline-none"
                                >
                                    <option value="">-- Ninguno (usar color fondo) --</option>
                                    {(projectData.assets || []).filter(a => a.type === 'image').map(asset => (
                                        <option key={asset.id} value={asset.url}>{asset.name}</option>
                                    ))}
                                </select>
                                <label className="px-2 py-1 bg-indigo-600/80 hover:bg-indigo-500 text-white rounded text-[10px] font-bold cursor-pointer shrink-0 transition-colors" title="Subir imagen para Skybox">
                                    Subir
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={(e) => {
                                            const inputEl = e.currentTarget;
                                            const file = inputEl.files?.[0];
                                            inputEl.value = '';
                                            if (!file) return;
                                            const reader = new FileReader();
                                            reader.onload = async (ev) => {
                                                let url = ev.target?.result as string;
                                                if (!url) return;
                                                try {
                                                    url = await compressImageBase64(url);
                                                } catch {}
                                                onAddAsset?.({
                                                    id: `asset_${Date.now()}`,
                                                    name: file.name,
                                                    type: 'image',
                                                    url
                                                });
                                                onUpdateScene({ skyboxImageUrl: url });
                                            };
                                            reader.readAsDataURL(file);
                                        }}
                                    />
                                </label>
                            </div>
                        </div>
                    </PropertyRow>
                </div>
            )}

            {/* Camera Limits */}
            <SectionHeader 
                title="Límites de Cámara (2D / 3D)" 
                icon={<Camera size={14} className="text-cyan-400" />} 
                isOpen={openSections.has('cameraBounds')}
                onToggle={() => toggleSection('cameraBounds')}
            />
            {openSections.has('cameraBounds') && activeScene && (
                <div className="bg-[#1a1a1a]/40 p-3 space-y-3">
                    <PropertyRow label="Habilitar Límites">
                        <button 
                            type="button"
                            onClick={() => {
                                const current = activeScene.cameraBounds || { enabled: false, x: 0, y: 0, width: projectData.gameWidth || 1024, height: projectData.gameHeight || 768 };
                                onUpdateScene({ cameraBounds: { ...current, enabled: !current.enabled } });
                            }}
                            className={`w-full py-1 text-[10px] font-bold rounded border transition-all cursor-pointer ${activeScene.cameraBounds?.enabled ? 'bg-cyan-600 border-cyan-400 text-white shadow-sm' : 'bg-[#2a2a2a] border-[#333333] text-gray-500 hover:text-gray-300'}`}
                        >
                            {activeScene.cameraBounds?.enabled ? 'SÍ (ACTIVO)' : 'NO (INACTIVO)'}
                        </button>
                    </PropertyRow>
                    {activeScene.cameraBounds?.enabled && (
                        <>
                            {/* Live status badge */}
                            <div className="p-2 bg-cyan-950/40 border border-cyan-500/30 rounded-lg text-[10px] space-y-1">
                                <div className="flex items-center justify-between text-cyan-300 font-bold">
                                    <span>Límite visible activo</span>
                                    <span className="font-mono text-cyan-200">{Math.round(activeScene.cameraBounds.width)} × {Math.round(activeScene.cameraBounds.height)} px</span>
                                </div>
                                <div className="text-gray-400 text-[9px] leading-tight">
                                    X: <span className="font-mono text-gray-200">{Math.round(activeScene.cameraBounds.x)}</span> → <span className="font-mono text-gray-200">{Math.round(activeScene.cameraBounds.x + activeScene.cameraBounds.width)}</span> · Y: <span className="font-mono text-gray-200">{Math.round(activeScene.cameraBounds.y)}</span> → <span className="font-mono text-gray-200">{Math.round(activeScene.cameraBounds.y + activeScene.cameraBounds.height)}</span>
                                </div>
                            </div>

                            {/* Coordinate inputs */}
                            <div className="grid grid-cols-2 gap-2">
                                <PropertyRow label="X Mínimo">
                                    <CompactInput 
                                        type="number" 
                                        value={activeScene.cameraBounds.x ?? 0} 
                                        onChange={val => {
                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: 1024, height: 768 };
                                            onUpdateScene({ cameraBounds: { ...cur, x: Math.round(Number(val) || 0) } });
                                        }} 
                                    />
                                </PropertyRow>
                                <PropertyRow label="Y Mínimo">
                                    <CompactInput 
                                        type="number" 
                                        value={activeScene.cameraBounds.y ?? 0} 
                                        onChange={val => {
                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: 1024, height: 768 };
                                            onUpdateScene({ cameraBounds: { ...cur, y: Math.round(Number(val) || 0) } });
                                        }} 
                                    />
                                </PropertyRow>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <PropertyRow label="Ancho Límite">
                                    <CompactInput 
                                        type="number" 
                                        value={activeScene.cameraBounds.width ?? 1024} 
                                        onChange={val => {
                                            const num = Math.max(50, Math.abs(Number(val) || 50));
                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: 1024, height: 768 };
                                            onUpdateScene({ cameraBounds: { ...cur, width: Math.round(num) } });
                                        }} 
                                    />
                                </PropertyRow>
                                <PropertyRow label="Alto Límite">
                                    <CompactInput 
                                        type="number" 
                                        value={activeScene.cameraBounds.height ?? 768} 
                                        onChange={val => {
                                            const num = Math.max(50, Math.abs(Number(val) || 50));
                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: 1024, height: 768 };
                                            onUpdateScene({ cameraBounds: { ...cur, height: Math.round(num) } });
                                        }} 
                                    />
                                </PropertyRow>
                            </div>

                            {/* Smart auto-fit buttons */}
                            <div className="space-y-1.5 pt-1">
                                <button 
                                    type="button"
                                    onClick={() => {
                                        const nonUi = activeScene.gameObjects.filter(o => !o.isUI);
                                        const gw = projectData.gameWidth || 1024;
                                        const gh = projectData.gameHeight || 768;
                                        if (nonUi.length === 0) {
                                            onUpdateScene({ 
                                                cameraBounds: { 
                                                    enabled: true, 
                                                    x: 0, 
                                                    y: 0, 
                                                    width: gw, 
                                                    height: gh 
                                                } 
                                            });
                                            return;
                                        }
                                        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                                        nonUi.forEach(o => {
                                            let ox = o.x ?? 0;
                                            let oy = o.y ?? 0;
                                            const ow = Math.max(10, o.width ?? 50);
                                            const oh = Math.max(10, o.height ?? 50);
                                            if (o.position3D) {
                                                ox = Math.round(o.position3D.x * 50 - ow / 2);
                                                oy = Math.round(o.position3D.z * 50 - oh / 2);
                                            }
                                            minX = Math.min(minX, ox);
                                            minY = Math.min(minY, oy);
                                            maxX = Math.max(maxX, ox + ow);
                                            maxY = Math.max(maxY, oy + oh);
                                        });
                                        const pad = 120;
                                        const finalX = Math.floor(minX - pad);
                                        const finalY = Math.floor(minY - pad);
                                        const finalW = Math.max(gw, Math.ceil(maxX - minX + pad * 2));
                                        const finalH = Math.max(gh, Math.ceil(maxY - minY + pad * 2));
                                        onUpdateScene({
                                            cameraBounds: {
                                                enabled: true,
                                                x: finalX,
                                                y: finalY,
                                                width: finalW,
                                                height: finalH
                                            }
                                        });
                                    }}
                                    className="w-full py-1.5 px-2 bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 hover:border-cyan-400 rounded-lg text-[10px] font-bold text-cyan-200 hover:text-white flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                                    title="Ajusta automáticamente el límite para envolver todos los objetos de la escena con margen de seguridad"
                                >
                                    <Sparkles size={11} className="text-cyan-400" />
                                    <span>Auto-ajustar a Objetos de la Escena</span>
                                </button>

                                <div className="grid grid-cols-2 gap-1.5">
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            const player = activeScene.gameObjects.find(o => 
                                                !o.isUI && (
                                                    (o.behaviors || []).some(b => ['Player3D', 'PlatformerCharacter', 'TopDownRPGMovement', 'FollowCamera', 'FollowCamera3D'].includes(b.name)) ||
                                                    ['player', 'jugador', 'player_1', 'jugador_1'].includes((o.name || '').toLowerCase())
                                                )
                                            ) || activeScene.gameObjects.find(o => !o.isUI);

                                            const gw = projectData.gameWidth || 1024;
                                            const gh = projectData.gameHeight || 768;
                                            const px = player ? (player.position3D ? player.position3D.x * 50 : (player.x ?? 0) + (player.width || 40) / 2) : gw / 2;
                                            const py = player ? (player.position3D ? player.position3D.z * 50 : (player.y ?? 0) + (player.height || 60) / 2) : gh / 2;

                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: gw, height: gh };
                                            const bw = Math.max(gw, cur.width || gw);
                                            const bh = Math.max(gh, cur.height || gh);

                                            onUpdateScene({
                                                cameraBounds: {
                                                    enabled: true,
                                                    x: Math.round(px - bw / 2),
                                                    y: Math.round(py - bh / 2),
                                                    width: bw,
                                                    height: bh
                                                }
                                            });
                                        }}
                                        className="py-1 px-1.5 bg-[#222530] hover:bg-[#2b3040] border border-white/[0.08] hover:border-cyan-400/40 rounded text-[9px] font-semibold text-gray-300 hover:text-white flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                                        title="Centra el recuadro del límite en la posición del personaje principal"
                                    >
                                        <Target size={10} className="text-indigo-400 shrink-0" />
                                        <span className="truncate">Centrar en Jugador</span>
                                    </button>

                                    <button 
                                        type="button"
                                        onClick={() => {
                                            onUpdateScene({ 
                                                cameraBounds: { 
                                                    enabled: true, 
                                                    x: 0, 
                                                    y: 0, 
                                                    width: projectData.gameWidth || 1024, 
                                                    height: projectData.gameHeight || 768 
                                                } 
                                            });
                                        }}
                                        className="py-1 px-1.5 bg-[#222530] hover:bg-[#2b3040] border border-white/[0.08] hover:border-cyan-400/40 rounded text-[9px] font-semibold text-gray-300 hover:text-white flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                                        title="Restaura los límites exactamente a la resolución del juego (1:1)"
                                    >
                                        <Maximize2 size={10} className="text-emerald-400 shrink-0" />
                                        <span className="truncate">Tamaño Juego (1:1)</span>
                                    </button>
                                </div>

                                <div className="grid grid-cols-2 gap-1.5">
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: 1024, height: 768 };
                                            const cx = cur.x + cur.width / 2;
                                            const cy = cur.y + cur.height / 2;
                                            const nw = Math.round(cur.width * 1.25);
                                            const nh = Math.round(cur.height * 1.25);
                                            onUpdateScene({
                                                cameraBounds: {
                                                    enabled: true,
                                                    x: Math.round(cx - nw / 2),
                                                    y: Math.round(cy - nh / 2),
                                                    width: nw,
                                                    height: nh
                                                }
                                            });
                                        }}
                                        className="py-1 border border-white/[0.08] hover:border-cyan-500/50 rounded text-[9px] font-semibold text-gray-400 hover:text-cyan-300 text-center transition-all bg-[#1a1c24] cursor-pointer"
                                    >
                                        +25% Expandir
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            const cur = activeScene.cameraBounds || { enabled: true, x: 0, y: 0, width: 1024, height: 768 };
                                            const cx = cur.x + cur.width / 2;
                                            const cy = cur.y + cur.height / 2;
                                            const nw = Math.max(100, Math.round(cur.width * 0.8));
                                            const nh = Math.max(100, Math.round(cur.height * 0.8));
                                            onUpdateScene({
                                                cameraBounds: {
                                                    enabled: true,
                                                    x: Math.round(cx - nw / 2),
                                                    y: Math.round(cy - nh / 2),
                                                    width: nw,
                                                    height: nh
                                                }
                                            });
                                        }}
                                        className="py-1 border border-white/[0.08] hover:border-cyan-500/50 rounded text-[9px] font-semibold text-gray-400 hover:text-cyan-300 text-center transition-all bg-[#1a1c24] cursor-pointer"
                                    >
                                        -20% Reducir
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            )}


            {/* Global Settings */}
            <SectionHeader 
                title="Configuración Proyecto" 
                icon={<Settings size={14} />} 
                isOpen={openSections.has('settings')}
                onToggle={() => toggleSection('settings')}
            />
            {openSections.has('settings') && (
                <div className="bg-[#1a1a1a]/40 pb-1">
                    <PropertyRow label="Ancho">
                        <CompactInput type="number" value={projectData.gameWidth} onChange={val => onUpdateProjectData({ gameWidth: val as number })} />
                    </PropertyRow>
                    <PropertyRow label="Alto">
                        <CompactInput type="number" value={projectData.gameHeight} onChange={val => onUpdateProjectData({ gameHeight: val as number })} />
                    </PropertyRow>
                    <PropertyRow label="Resolución">
                        <select 
                            className="w-full bg-[#1a1a1a] border border-transparent rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none"
                            onChange={e => {
                                const [w, h] = e.target.value.split('x').map(Number);
                                onUpdateProjectData({ gameWidth: w, gameHeight: h });
                            }}
                        >
                            <option value="1280x720">HD (1280x720)</option>
                            <option value="1920x1080">FHD (1920x1080)</option>
                            <option value="3840x2160">4K Ultra HD (3840x2160)</option>
                            <option value="1024x768">XGA (1024x768)</option>
                            <option value="custom">Custom</option>
                        </select>
                    </PropertyRow>
                    <PropertyRow label="FPS Juego (10-60)">
                        <div className="flex items-center gap-2 w-full">
                            <input 
                                type="range" 
                                min="10" 
                                max="60" 
                                value={projectData.fps || 60} 
                                onChange={e => onUpdateProjectData({ fps: Number(e.target.value) })}
                                className="w-[65%] h-1 bg-stone-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                            />
                            <span className="text-[10px] text-gray-300 font-mono w-[35%] text-right font-bold">
                                {projectData.fps || 60} FPS
                            </span>
                        </div>
                    </PropertyRow>
                    <PropertyRow label="Sprites HD / 4K">
                        <div className="flex flex-col gap-1.5 pt-0.5">
                            <div className="flex items-center gap-2">
                                <input 
                                    type="checkbox" 
                                    id="hd-rendering-chk"
                                    checked={projectData.hdRendering !== false} 
                                    onChange={e => onUpdateProjectData({ hdRendering: e.target.checked })}
                                    className="w-3.5 h-3.5 rounded border-[#333333] bg-[#1a1a1a] text-indigo-600 focus:ring-indigo-500 accent-indigo-500 cursor-pointer"
                                />
                                <label htmlFor="hd-rendering-chk" className="text-[10px] text-gray-400 cursor-pointer select-none">Renderizado HD (Suavizado de texturas)</label>
                            </div>
                            <div className="flex items-center gap-2">
                                <input 
                                    type="checkbox" 
                                    id="uhd-rendering-chk"
                                    checked={projectData.fourKRendering === true} 
                                    onChange={e => onUpdateProjectData({ fourKRendering: e.target.checked })}
                                    className="w-3.5 h-3.5 rounded border-[#333333] bg-[#1a1a1a] text-indigo-600 focus:ring-indigo-500 accent-indigo-500 cursor-pointer"
                                />
                                <label htmlFor="uhd-rendering-chk" className="text-[10px] text-gray-400 cursor-pointer select-none">Habilitar renderizado supremo 4K UHD</label>
                            </div>
                        </div>
                    </PropertyRow>

                    <div className="border-t border-stone-800/80 my-2 pt-2 px-1">
                        <span className="text-[9px] font-bold text-indigo-400 uppercase tracking-widest block mb-2 px-3">
                            Joystick Virtual Tactil
                        </span>
                        <PropertyRow label="Habilitar Joystick">
                            <button 
                                onClick={() => {
                                    const current = projectData.joystick || { enabled: false, position: 'left' };
                                    onUpdateProjectData({ joystick: { ...current, enabled: !current.enabled } });
                                }}
                                className={`w-full py-1 text-[10px] font-bold rounded m-0.5 border transition-all ${projectData.joystick?.enabled ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-[#2a2a2a] border-[#333333] text-gray-500'}`}
                            >
                                {projectData.joystick?.enabled ? 'SÍ (HABILITADO)' : 'NO (DESHABILITADO)'}
                            </button>
                        </PropertyRow>
                        {projectData.joystick?.enabled && (
                            <>
                                <PropertyRow label="Posición">
                                    <select 
                                        className="w-full bg-[#1a1a1a] border border-transparent rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none"
                                        value={projectData.joystick.position || 'left'}
                                        onChange={e => onUpdateProjectData({ joystick: { ...projectData.joystick, position: e.target.value as 'left' | 'right' } })}
                                    >
                                        <option value="left">Izquierda (Predeterminado)</option>
                                        <option value="right">Derecha</option>
                                    </select>
                                </PropertyRow>
                                <PropertyRow label="Tamaño (px)">
                                    <CompactInput 
                                        type="number" 
                                        value={projectData.joystick.size || 120} 
                                        onChange={v => onUpdateProjectData({ joystick: { ...projectData.joystick, size: Number(v) } })} 
                                    />
                                </PropertyRow>
                                <PropertyRow label="Opacidad Base">
                                    <div className="flex items-center gap-2 w-full">
                                        <input 
                                            type="range" 
                                            min="0.05" 
                                            max="1" 
                                            step="0.05"
                                            value={projectData.joystick.opacity ?? 0.1} 
                                            onChange={e => onUpdateProjectData({ joystick: { ...projectData.joystick, opacity: Number(e.target.value) } })}
                                            className="w-[65%] h-1 bg-stone-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                                        />
                                        <span className="text-[10px] text-gray-300 font-mono w-[35%] text-right font-bold">
                                            {Math.round((projectData.joystick.opacity ?? 0.1) * 100)}%
                                        </span>
                                    </div>
                                </PropertyRow>
                                <PropertyRow label="Imagen Base">
                                    <select 
                                        className="w-full bg-[#1a1a1a] border border-transparent rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none font-mono"
                                        value={projectData.joystick.backgroundImageUrl || ''}
                                        onChange={e => onUpdateProjectData({ joystick: { ...projectData.joystick, backgroundImageUrl: e.target.value } })}
                                    >
                                        <option value="">Sin imagen (Color sólido)</option>
                                        {projectData.assets?.filter(a => a.type === 'image').map(asset => (
                                            <option key={asset.id} value={asset.url}>{asset.name}</option>
                                        ))}
                                    </select>
                                </PropertyRow>
                                <PropertyRow label="Imagen Knob">
                                    <select 
                                        className="w-full bg-[#1a1a1a] border border-transparent rounded px-1.5 py-0.5 text-[11px] text-gray-200 focus:outline-none font-mono"
                                        value={projectData.joystick.handleImageUrl || ''}
                                        onChange={e => onUpdateProjectData({ joystick: { ...projectData.joystick, handleImageUrl: e.target.value } })}
                                    >
                                        <option value="">Sin imagen (Color sólido)</option>
                                        {projectData.assets?.filter(a => a.type === 'image').map(asset => (
                                            <option key={asset.id} value={asset.url}>{asset.name}</option>
                                        ))}
                                    </select>
                                </PropertyRow>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* Global Variables */}
            <SectionHeader 
                title={t('properties.variables') || 'Variables Globales'} 
                icon={<Database size={14} />} 
                isOpen={openSections.has('globalVariables')}
                onToggle={() => toggleSection('globalVariables')}
                action={
                    <button 
                        onClick={(e) => {
                            e.stopPropagation();
                            const currentVars = projectData.globalVariables || [];
                            const newVar: Variable = {
                                name: `variable_${currentVars.length + 1}`,
                                value: 0
                            };
                            onUpdateProjectData({ globalVariables: [...currentVars, newVar] });
                        }}
                        className="p-1 hover:bg-white/10 rounded text-indigo-400 font-bold"
                        title={t('properties.addVariable') || 'Añadir Variable'}
                    >
                        <Plus size={14} />
                    </button>
                }
            />
            {openSections.has('globalVariables') && (
                <div className="bg-[#1a1a1a]/40 p-3 space-y-2">
                    {(!projectData.globalVariables || projectData.globalVariables.length === 0) ? (
                        <div className="text-[10px] text-gray-500 italic text-center py-4 bg-[#151515]/60 rounded border border-dashed border-[#333333]">
                            {t('properties.noVariables') || 'No hay variables globales definidas.'}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {(projectData.globalVariables || []).map((v, index) => {
                                const handleDelete = () => {
                                    const nextVars = (projectData.globalVariables || []).filter((_, i) => i !== index);
                                    onUpdateProjectData({ globalVariables: nextVars });
                                };
                                const handleNameChange = (newName: string) => {
                                    const nextVars = (projectData.globalVariables || []).map((item, i) => 
                                        i === index ? { ...item, name: newName } : item
                                    );
                                    onUpdateProjectData({ globalVariables: nextVars });
                                };
                                const handleValueChange = (newVal: string | number) => {
                                    const nextVars = (projectData.globalVariables || []).map((item, i) => 
                                        i === index ? { ...item, value: newVal } : item
                                    );
                                    onUpdateProjectData({ globalVariables: nextVars });
                                };

                                return (
                                    <div key={index} className="flex flex-col gap-1.5 p-2 rounded bg-[#1c1c1c]/40 border border-[#333333]">
                                        <div className="flex items-center gap-1.5 justify-between">
                                            <input 
                                                type="text"
                                                value={v.name}
                                                onChange={(e) => handleNameChange(e.target.value)}
                                                className="bg-[#161616] border border-transparent hover:border-[#444444] focus:border-indigo-500 rounded px-1.5 py-0.5 text-[10px] font-bold font-mono text-indigo-300 w-2/3 focus:outline-none"
                                                placeholder={t('properties.variableName') || 'Nombre'}
                                            />
                                            <button 
                                                onClick={handleDelete}
                                                className="p-1 text-red-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                                                title="Eliminar variable"
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider pl-1.5 mr-1">Valor</span>
                                            <div className="flex-grow">
                                                <CompactInput 
                                                    type={typeof v.value === 'number' ? 'number' : 'text'}
                                                    value={typeof v.value === 'boolean' ? String(v.value) : (v.value as string | number ?? '')}
                                                    onChange={handleValueChange}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <button 
                        onClick={() => {
                            const currentVars = projectData.globalVariables || [];
                            const newVar: Variable = {
                                name: `variable_${currentVars.length + 1}`,
                                value: 0
                            };
                            onUpdateProjectData({ globalVariables: [...currentVars, newVar] });
                        }}
                        className="w-full py-1.5 border border-[#333333] hover:border-indigo-500 rounded text-[10px] uppercase font-bold text-gray-400 hover:text-indigo-400 text-center transition-all bg-[#2a2a2a]/40"
                    >
                        + {t('properties.addVariable') || 'Añadir Variable'}
                    </button>
                </div>
            )}
          </div>
        )}
      </div>

      {/* Clean Inspector Footer */}
      <div className="h-8 px-3 border-t border-white/[0.08] flex items-center justify-between bg-[#0d0f15] text-[10px] text-gray-500">
         <span>{selectedObject ? `Objeto: ${selectedObject.name}` : activeScene ? `Escena: ${activeScene.name}` : 'Inspector'}</span>
         <span className="font-mono tabular-nums">{activeScene?.gameObjects.length ?? 0} nodos</span>
      </div>
    </div>
  );
};

export default PropertiesInspector;
