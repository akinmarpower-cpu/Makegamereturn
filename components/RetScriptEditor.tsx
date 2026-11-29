import React, { useState, useMemo, useRef, useEffect } from 'react';
import type {
  Animation,
  GameAsset,
  GameEvent,
  GameObject,
  PoseAnimation,
  Scene,
  Variable,
} from '../types';
import {
  RETSCRIPT_ACTION_SPECS,
  RETSCRIPT_FUNCTION_TEMPLATES,
  RETSCRIPT_TRIGGER_SPECS,
  buildSnippetCall,
  eventsToRetScript,
  parseRetScript,
  type RetScriptContext,
  type RetScriptSpec,
} from '../utils/retScript';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  FileCode2,
  Film,
  FolderKanban,
  Music,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Volume2,
  AlertTriangle,
  Layers,
  Globe,
  Clapperboard,
  Save,
} from 'lucide-react';

interface RetScriptEditorProps {
  scene: Scene | undefined;
  allScenes: Scene[];
  animations: Animation[];
  poseAnimations: PoseAnimation[];
  assets: GameAsset[];
  globalObjects?: GameObject[];
  globalVariables: Variable[];
  onApplyEvents: (events: GameEvent[], sourceCode: string) => void;
  onSaveRetScript?: (events: GameEvent[], sourceCode: string) => void;
  onSaveDraft?: (sourceCode: string) => void;
  saveTrigger?: number;
  onShowNotice?: (msg: string) => void;
}

type SidebarTab = 'snippets' | 'project';

export const RetScriptEditor: React.FC<RetScriptEditorProps> = ({
  scene,
  allScenes,
  animations,
  poseAnimations,
  assets,
  globalObjects = [],
  globalVariables,
  onApplyEvents,
  onSaveRetScript,
  onSaveDraft,
  saveTrigger = 0,
  onShowNotice,
}) => {
  const sceneObjectNames = useMemo(
    () => Array.from(new Set((scene?.gameObjects || []).map((o) => o.name).filter(Boolean))),
    [scene?.gameObjects]
  );

  const globalObjectNames = useMemo(() => {
    const set = new Set<string>();
    globalObjects.forEach((o) => {
      if (o.name) set.add(o.name);
      o._globalChildren?.forEach((ch) => {
        if (ch.name) set.add(ch.name);
      });
    });
    return Array.from(set);
  }, [globalObjects]);

  const ctx: RetScriptContext = useMemo(
    () => ({
      scene,
      allScenes,
      animations,
      poseAnimations,
      assets,
      globalObjectsNames: globalObjectNames,
      globalVariables,
    }),
    [scene, allScenes, animations, poseAnimations, assets, globalObjectNames, globalVariables]
  );

  const objectNames = useMemo(() => {
    const set = new Set<string>([...sceneObjectNames, ...globalObjectNames]);
    return Array.from(set);
  }, [sceneObjectNames, globalObjectNames]);

  const formatObjectLabel = (name: string) => {
    if (!sceneObjectNames.includes(name) && globalObjectNames.includes(name)) {
      return `🌐 ${name} (Global)`;
    }
    return name;
  };

  const audioAssets = useMemo(() => assets.filter((a) => a.type === 'audio'), [assets]);
  const videoAssets = useMemo(() => assets.filter((a) => a.type === 'video'), [assets]);
  const imageAssets = useMemo(() => assets.filter((a) => a.type === 'image'), [assets]);
  const modelAssets = useMemo(
    () => assets.filter((a) => a.type === '3d-model' || String(a.type) === 'model'),
    [assets]
  );

  const sceneId = scene?.id;
  const computeInitialCode = () => {
    if (typeof scene?.retScript === 'string') {
      return scene.retScript;
    }
    const existingRetEvents = scene?.retScriptEvents || [];
    if (existingRetEvents.length > 0) {
      return eventsToRetScript(existingRetEvents, ctx);
    }
    return '';
  };

  const [code, setCode] = useState<string>(computeInitialCode);
  const [lastSceneId, setLastSceneId] = useState<string | undefined>(sceneId);
  const [isDirty, setIsDirty] = useState(false);
  const [savedJustNow, setSavedJustNow] = useState(false);

  const latestCodeRef = useRef(code);
  latestCodeRef.current = code;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  // Reload code only when switching to a different scene (never clobbered by visual events)
  useEffect(() => {
    if (sceneId !== lastSceneId) {
      setCode(computeInitialCode());
      setIsDirty(false);
      setLastSceneId(sceneId);
    }
  }, [sceneId, lastSceneId]);

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('snippets');
  const [searchQuery, setSearchQuery] = useState('');
  const [snippetKindFilter, setSnippetKindFilter] = useState<'all' | 'trigger' | 'action'>('all');

  // New RetFunction multi-condition & multi-action builder
  const [showNewFnBuilder, setShowNewFnBuilder] = useState(false);
  const [newFnName, setNewFnName] = useState('NuevaFuncion');
  const [builderConditions, setBuilderConditions] = useState<Array<{ object: string; trigger: string }>>([
    { object: 'System', trigger: 'OnKeyPress' },
  ]);
  const [builderActions, setBuilderActions] = useState<Array<{ object: string; action: string; extraArg: string }>>([
    { object: objectNames[0] || 'Player', action: 'ForceJump', extraArg: '' },
  ]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [cursorPos, setCursorPos] = useState(0);

  const parseResult = useMemo(
    () => parseRetScript(code, ctx, scene?.retScriptEvents || []),
    [code, ctx, scene?.retScriptEvents]
  );

  const parseResultRef = useRef(parseResult);
  parseResultRef.current = parseResult;
  const onApplyEventsRef = useRef(onApplyEvents);
  onApplyEventsRef.current = onApplyEvents;
  const onSaveDraftRef = useRef(onSaveDraft);
  onSaveDraftRef.current = onSaveDraft;

  // Auto-preserve user's RetScript edits if modal closes or tab switches
  useEffect(() => {
    return () => {
      if (isDirtyRef.current) {
        const res = parseResultRef.current;
        if (res.errors.length === 0) {
          onApplyEventsRef.current(res.events, latestCodeRef.current);
        } else {
          onSaveDraftRef.current?.(latestCodeRef.current);
        }
      }
    };
  }, []);

  const lines = useMemo(() => code.split('\n'), [code]);

  // Keep builder default object valid when scene objects change
  useEffect(() => {
    if (objectNames.length > 0) {
      setBuilderActions((prev) =>
        prev.map((a) =>
          !objectNames.includes(a.object) && a.object !== 'System'
            ? { ...a, object: objectNames[0] }
            : a
        )
      );
    }
  }, [objectNames]);

  // Autocomplete context detection near cursor
  const autocompleteSuggestions = useMemo(() => {
    const before = code.slice(0, cursorPos);
    const currentLine = before.split('\n').pop() || '';
    const trimmed = currentLine.trimStart();

    // Detect "Object.prefix"
    const dotMatch = currentLine.match(/([a-zA-Z0-9_áéíóúÁÉÍÓÚñÑüÜ-]+)\.([a-zA-Z0-9_]*)$/);
    if (dotMatch) {
      const objToken = dotMatch[1];
      const prefix = dotMatch[2].toLowerCase();
      const hasEquals = currentLine.includes('=');
      const specs = hasEquals
        ? RETSCRIPT_ACTION_SPECS
        : trimmed.toLowerCase().startsWith('si ') || trimmed.toLowerCase().startsWith('cuando ')
        ? RETSCRIPT_TRIGGER_SPECS
        : [...RETSCRIPT_TRIGGER_SPECS, ...RETSCRIPT_ACTION_SPECS];

      return specs
        .filter(
          (s) =>
            !prefix ||
            s.name.toLowerCase().includes(prefix) ||
            s.labelEs.toLowerCase().includes(prefix)
        )
        .slice(0, 12)
        .map((s) => ({
          id: `${s.kind}:${s.name}`,
          label: `${objToken}.${s.name}`,
          detail: s.labelEs,
          kind: s.kind,
          replacePrefixLength: dotMatch[0].length,
          insertText: `${objToken}.${buildSnippetCall(s, ctx).split('.').slice(1).join('.')}`,
        }));
    }

    // Detect typing inside quotes PlayAnimation("... or SetBackgroundMusic("...
    const quoteMatch = currentLine.match(/([a-zA-Z0-9_]+)\(\s*"([^"]*)$/);
    if (quoteMatch) {
      const method = quoteMatch[1].toLowerCase();
      const q = quoteMatch[2].toLowerCase();
      let pool: { name: string; detail: string }[] = [];
      if (method.includes('playanimation3d')) {
        pool = poseAnimations.map((p) => ({ name: p.name, detail: 'Animación 3D' }));
      } else if (method.includes('playanimation') || method.includes('animacion')) {
        pool = animations.map((a) => ({ name: a.name, detail: 'Animación 2D' }));
      } else if (method.includes('music') || method.includes('sound') || method.includes('musica') || method.includes('sonido')) {
        pool = audioAssets.map((a) => ({ name: a.name, detail: 'Audio/Música' }));
      } else if (method.includes('scene') || method.includes('escena')) {
        pool = allScenes.map((s) => ({ name: s.name, detail: 'Escena' }));
      } else if (method.includes('variable') || method.includes('booleana')) {
        pool = globalVariables.map((v) => ({ name: v.name, detail: `Global (${v.value})` }));
      } else if (method.includes('video')) {
        pool = videoAssets.map((v) => ({ name: v.name, detail: 'Vídeo' }));
      } else if (method.includes('skin') || method.includes('skybox')) {
        pool = imageAssets.map((i) => ({ name: i.name, detail: 'Imagen' }));
      } else if (method.includes('model')) {
        pool = modelAssets.map((m) => ({ name: m.name, detail: 'Modelo 3D' }));
      } else {
        pool = objectNames.map((n) => ({
          name: n,
          detail: globalObjectNames.includes(n) && !sceneObjectNames.includes(n) ? 'Objeto Global 🌐' : 'Objeto',
        }));
      }
      return pool
        .filter((item) => !q || item.name.toLowerCase().includes(q))
        .slice(0, 10)
        .map((item) => ({
          id: `res:${item.name}`,
          label: item.name,
          detail: item.detail,
          kind: 'resource' as const,
          replacePrefixLength: quoteMatch[2].length,
          insertText: item.name,
        }));
    }

    return [];
  }, [
    code,
    cursorPos,
    ctx,
    animations,
    poseAnimations,
    audioAssets,
    allScenes,
    globalVariables,
    videoAssets,
    imageAssets,
    modelAssets,
    objectNames,
  ]);

  const updateCursorFromRef = () => {
    if (textareaRef.current) {
      setCursorPos(textareaRef.current.selectionStart);
    }
  };

  const insertTextAtCursor = (textToInsert: string, replaceBeforeCursor = 0) => {
    const el = textareaRef.current;
    const pos = el ? el.selectionStart : cursorPos;
    const endPos = el ? el.selectionEnd : pos;
    const start = Math.max(0, pos - replaceBeforeCursor);
    const nextCode = code.slice(0, start) + textToInsert + code.slice(endPos);
    setCode(nextCode);
    setIsDirty(true);
    const nextCaret = start + textToInsert.length;
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        setCursorPos(nextCaret);
      }
    });
  };

  const isCursorInsideQuotes = () => {
    const before = code.slice(0, cursorPos);
    const line = before.split('\n').pop() || '';
    const quotesCount = (line.match(/"/g) || []).length;
    return quotesCount % 2 === 1;
  };

  const handleInsertSpecSnippet = (spec: RetScriptSpec) => {
    const call = buildSnippetCall(spec, ctx);
    const before = code.slice(0, cursorPos);
    const currentLineStart = before.lastIndexOf('\n') + 1;
    const currentLineBeforeCursor = before.slice(currentLineStart);
    const trimmedBefore = currentLineBeforeCursor.trim();

    const insideBraces =
      (before.match(/\{/g) || []).length > (before.match(/\}/g) || []).length;

    if (spec.kind === 'trigger') {
      if (insideBraces) {
        if (trimmedBefore === '' || trimmedBefore === 'Si') {
          const prefix = trimmedBefore === 'Si' ? ' ' : '  Si ';
          const suffix = currentLineBeforeCursor.includes('=') ? '' : ` = ${objectNames[0] || 'System'}.SetVisible(true).`;
          insertTextAtCursor(`${prefix}${call}${suffix}`);
          return;
        }
        if (!currentLineBeforeCursor.includes('=')) {
          insertTextAtCursor(` & ${call}`);
          return;
        }
      }
      // Outside braces or on a completed rule line -> insert a full RetFunction snippet
      const fnName = `Fn_${spec.name}`;
      const defaultAct = buildSnippetCall(
        RETSCRIPT_ACTION_SPECS.find((a) => a.name === (spec.is3D ? 'Rotate3D' : 'ForceJump')) ||
          RETSCRIPT_ACTION_SPECS[0],
        ctx
      );
      const block = `\n\nRetFunction ${fnName} {\n  Si ${call} = ${defaultAct}.\n}`;
      setCode((prev) => `${prev.trimEnd()}${block}\n`);
      setIsDirty(true);
      onShowNotice?.(`Snippet RetFunction ${fnName} añadido.`);
      return;
    }

    // Action snippet
    if (insideBraces) {
      if (currentLineBeforeCursor.includes('=')) {
        const afterEq = currentLineBeforeCursor.split('=').slice(1).join('=').trim();
        if (afterEq === '') {
          insertTextAtCursor(` ${call}.`);
        } else {
          // Strip trailing period on current line if cursor is right after it
          if (afterEq.endsWith('.')) {
            insertTextAtCursor(`, ${call}.`, 1);
          } else {
            insertTextAtCursor(`, ${call}`);
          }
        }
        return;
      }
      if (trimmedBefore === '') {
        insertTextAtCursor(`  Si System.Always() = ${call}.\n`);
        return;
      }
    }

    const fnName = `Fn_${spec.name}`;
    const block = `\n\nRetFunction ${fnName} {\n  Si System.OnStart() = ${call}.\n}`;
    setCode((prev) => `${prev.trimEnd()}${block}\n`);
    setIsDirty(true);
    onShowNotice?.(`Snippet RetFunction ${fnName} añadido.`);
  };

  const handleInsertTemplate = (templateId: string) => {
    const tpl = RETSCRIPT_FUNCTION_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const cleanName = newFnName.trim().replace(/[^a-zA-Z0-9_]/g, '_') || undefined;
    const generated = tpl.buildCode(ctx, cleanName);
    setCode((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${generated}\n` : `${generated}\n`));
    setIsDirty(true);
    onShowNotice?.(`Plantilla "${tpl.title}" insertada.`);
  };

  const handleCreateCustomRetFunction = () => {
    let uses3D = scene?.sceneMode === '3d';

    const condParts = builderConditions.map((row) => {
      const condSpec =
        RETSCRIPT_TRIGGER_SPECS.find((t) => t.name === row.trigger) || RETSCRIPT_TRIGGER_SPECS[0];
      if (condSpec.is3D) uses3D = true;
      const rawCondCall = buildSnippetCall(condSpec, ctx);
      const condMethod = rawCondCall.slice(rawCondCall.indexOf('.') + 1);
      return `${row.object || 'System'}.${condMethod}`;
    });

    const actParts = builderActions.map((row) => {
      const actSpec =
        RETSCRIPT_ACTION_SPECS.find((a) => a.name === row.action) || RETSCRIPT_ACTION_SPECS[0];
      if (actSpec.is3D) uses3D = true;
      const rawActCall = buildSnippetCall(actSpec, ctx, row.extraArg || undefined);
      const actMethod = rawActCall.slice(rawActCall.indexOf('.') + 1);
      return `${row.object || 'System'}.${actMethod}`;
    });

    const safeName =
      (newFnName || 'MiRetFuncion')
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_]/g, '_') || 'MiRetFuncion';

    const prefix3D = uses3D ? '@3D ' : '';
    const fnCode = `${prefix3D}RetFunction ${safeName} {\n  Si ${condParts.join(' & ')} = ${actParts.join(', ')}.\n}`;
    setCode((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${fnCode}\n` : `${fnCode}\n`));
    setIsDirty(true);
    setShowNewFnBuilder(false);
    onShowNotice?.(`RetFunction "${safeName}" creada (${condParts.length} cond, ${actParts.length} acc) con punto final.`);
  };

  const handleImportVisualEvents = () => {
    const visual = scene?.events || [];
    if (visual.length === 0) {
      onShowNotice?.('No hay eventos visuales para importar en esta escena.');
      return;
    }
    const imported = eventsToRetScript(visual, ctx);
    setCode((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${imported}\n` : imported));
    setIsDirty(true);
    onShowNotice?.(`Se importaron ${visual.length} evento(s) visuales al editor RetScript (sin duplicarlos en visual).`);
  };

  const handleApply = () => {
    if (parseResult.errors.length > 0) {
      onShowNotice?.('Corrige los errores de sintaxis (recuerda terminar cada regla con punto ".") antes de aplicar.');
      return;
    }
    onApplyEvents(parseResult.events, code);
    setIsDirty(false);
  };

  const handleSave = () => {
    if (parseResult.errors.length > 0) {
      onSaveDraft?.(code);
      onShowNotice?.('Borrador guardado, pero hay errores de sintaxis (recuerda terminar cada regla con ".").');
      return;
    }
    if (onSaveRetScript) {
      onSaveRetScript(parseResult.events, code);
    } else {
      onApplyEvents(parseResult.events, code);
    }
    setIsDirty(false);
    setSavedJustNow(true);
    setTimeout(() => setSavedJustNow(false), 2200);
  };

  const prevSaveTriggerRef = useRef(saveTrigger);
  useEffect(() => {
    if (saveTrigger !== prevSaveTriggerRef.current) {
      prevSaveTriggerRef.current = saveTrigger;
      handleSave();
    }
  });

  const jumpToLine = (lineNumber: number) => {
    const targetLine = Math.max(1, lineNumber);
    let offset = 0;
    for (let i = 0; i < targetLine - 1 && i < lines.length; i++) {
      offset += lines[i].length + 1;
    }
    if (textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(offset, offset + (lines[targetLine - 1]?.length || 0));
      setCursorPos(offset);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      insertTextAtCursor('  ');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      handleSave();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    }
  };

  const filteredTriggers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return RETSCRIPT_TRIGGER_SPECS.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.labelEs.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const filteredActions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return RETSCRIPT_ACTION_SPECS.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.labelEs.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const getExtraOptionsForAction = (actionName: string) => {
    const spec = RETSCRIPT_ACTION_SPECS.find((a) => a.name === actionName);
    if (!spec) return null;
    if (spec.name === 'PlayAnimation') {
      return { label: 'Animación 2D', items: animations.map((a) => a.name) };
    }
    if (spec.name === 'PlayAnimation3D') {
      return { label: 'Animación 3D', items: poseAnimations.map((p) => p.name) };
    }
    if (spec.name === 'PlaySound' || spec.name === 'SetBackgroundMusic') {
      return { label: 'Audio / Música', items: audioAssets.map((a) => a.name) };
    }
    if (spec.name === 'GoToScene' || spec.name === 'SetSceneUnlocked') {
      return { label: 'Escena', items: allScenes.map((s) => s.name) };
    }
    if (spec.name.includes('Variable')) {
      return { label: 'Variable Global', items: globalVariables.map((v) => v.name) };
    }
    if (spec.name === 'PlayVideo' || spec.name === 'PauseVideo') {
      return { label: 'Vídeo', items: videoAssets.map((v) => v.name) };
    }
    if (
      ['CreateObject', 'CreateObject3D', 'GenerateObjectAt', 'Knockback', 'FollowObject', 'MoveTowards3D', 'LookAtObject3D', 'TeleportToObject', 'SetParent'].includes(spec.name) &&
      objectNames.length > 0
    ) {
      return { label: 'Objeto / Global', items: objectNames };
    }
    return null;
  };

  return (
    <div className="flex-grow min-h-0 flex flex-col bg-[#0e0e12] text-gray-100 overflow-hidden">
      {/* Top RetScript Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#15151b] border-b border-gray-800 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-bold">
            <Code2 size={14} />
            RetScript
          </span>
          <span
            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/40 text-emerald-300"
            title="RetScript compila de forma separada sin generar eventos visuales para optimizar rendimiento y exportación"
          >
            Separado · Optimizado para Exportar
          </span>
          <span className="text-[11px] text-gray-400 hidden xl:inline">
            <code className="text-amber-300 font-mono">Si Cond1 &amp; Cond2 = Accion1, Accion2.</code>
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowNewFnBuilder((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold border transition-colors ${
              showNewFnBuilder
                ? 'bg-cyan-600 border-cyan-400 text-white'
                : 'bg-cyan-950/60 hover:bg-cyan-900/70 border-cyan-600/40 text-cyan-200'
            }`}
          >
            <Plus size={14} />
            Crear RetFunction (Snippet)
          </button>

          {(scene?.events?.length || 0) > 0 && (
            <button
              type="button"
              onClick={handleImportVisualEvents}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold border bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200 transition-colors"
              title="Importar eventos visuales existentes al código RetScript (no modifica ni genera eventos visuales)"
            >
              <RefreshCw size={13} />
              Importar Visuales ({scene?.events?.length || 0})
            </button>
          )}

          <button
            type="button"
            onClick={handleApply}
            disabled={parseResult.errors.length > 0}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold border transition-colors ${
              parseResult.errors.length > 0
                ? 'bg-gray-800 border-gray-700 text-gray-500 cursor-not-allowed'
                : 'bg-gray-800 hover:bg-gray-700 border-gray-600 text-cyan-200'
            }`}
            title="Compilar reglas RetScript activas sin crear eventos visuales"
          >
            <Play size={13} />
            Aplicar ({parseResult.events.length})
          </button>

          <button
            type="button"
            data-testid="retscript-save-btn"
            onClick={handleSave}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold shadow transition-colors ${
              savedJustNow
                ? 'bg-emerald-500 text-white'
                : parseResult.errors.length > 0
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
            title="Guardar RetScript y persistir cambios en el proyecto (Ctrl+S)"
          >
            <Save size={13} />
            {savedJustNow ? 'Guardado ✓' : 'Guardar'}
          </button>
        </div>
      </div>

      {/* Quick Multi-Condition & Multi-Action RetFunction Creator */}
      {showNewFnBuilder && (
        <div className="px-4 py-3 bg-[#131722] border-b border-cyan-500/30 space-y-2.5 shrink-0 max-h-[42vh] overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-cyan-400" />
              <span className="text-xs font-bold text-cyan-200">
                Constructor RetFunction (Múltiples Condiciones &amp; Acciones + punto final &ldquo;.&rdquo;)
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] uppercase tracking-wider text-gray-400">Plantillas:</span>
              {RETSCRIPT_FUNCTION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleInsertTemplate(tpl.id)}
                  className="px-2 py-1 rounded bg-gray-800 hover:bg-cyan-700/70 border border-gray-700 text-[11px] font-semibold text-gray-200 transition-colors"
                  title={tpl.description}
                >
                  + {tpl.title}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-black/40 p-2.5 rounded-lg border border-white/10 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-cyan-400">RetFunction</span>
                <input
                  type="text"
                  value={newFnName}
                  onChange={(e) => setNewFnName(e.target.value)}
                  placeholder="NombreFuncion"
                  className="bg-gray-900 border border-cyan-500/40 rounded px-2 py-1 text-xs font-mono text-white w-44"
                />
              </div>
              <button
                type="button"
                onClick={handleCreateCustomRetFunction}
                className="px-3.5 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white shadow"
              >
                Insertar RetFunction ({builderConditions.length} Si → {builderActions.length} Acc)
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {/* Multiple Conditions Column */}
              <div className="space-y-1.5 bg-red-950/15 border border-red-900/40 rounded-md p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-red-300">
                    Condiciones (Si ... &amp; ...)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBuilderConditions((prev) => [
                        ...prev,
                        { object: objectNames[0] || 'Player', trigger: 'IsOnGround' },
                      ])
                    }
                    className="px-2 py-0.5 rounded bg-red-900/50 hover:bg-red-700 text-[10px] font-bold text-red-100"
                  >
                    + Condición
                  </button>
                </div>
                {builderConditions.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-mono font-bold text-amber-400 w-5">
                      {idx === 0 ? 'Si' : '&'}
                    </span>
                    <select
                      value={row.object}
                      onChange={(e) =>
                        setBuilderConditions((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, object: e.target.value } : it))
                        )
                      }
                      className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-100"
                    >
                      <option value="System">System</option>
                      {objectNames.map((n) => (
                        <option key={n} value={n}>
                          {formatObjectLabel(n)}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.trigger}
                      onChange={(e) =>
                        setBuilderConditions((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, trigger: e.target.value } : it))
                        )
                      }
                      className="flex-1 min-w-[140px] bg-gray-900 border border-red-500/40 rounded px-2 py-1 text-xs text-red-200"
                    >
                      {RETSCRIPT_TRIGGER_SPECS.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name} ({t.labelEs})
                        </option>
                      ))}
                    </select>
                    {builderConditions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setBuilderConditions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="px-1.5 py-0.5 rounded bg-red-950 hover:bg-red-800 text-xs text-red-300 font-bold"
                        title="Quitar condición"
                      >
                        &times;
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Multiple Actions Column */}
              <div className="space-y-1.5 bg-blue-950/15 border border-blue-900/40 rounded-md p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-300">
                    Acciones (= ..., ... .)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBuilderActions((prev) => [
                        ...prev,
                        { object: objectNames[0] || 'Player', action: 'PlayAnimation', extraArg: '' },
                      ])
                    }
                    className="px-2 py-0.5 rounded bg-blue-900/50 hover:bg-blue-700 text-[10px] font-bold text-blue-100"
                  >
                    + Acción
                  </button>
                </div>
                {builderActions.map((row, idx) => {
                  const extraOpts = getExtraOptionsForAction(row.action);
                  return (
                    <div key={idx} className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono font-bold text-emerald-400 w-4">
                        {idx === 0 ? '=' : ','}
                      </span>
                      <select
                        value={row.object}
                        onChange={(e) =>
                          setBuilderActions((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, object: e.target.value } : it))
                          )
                        }
                        className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-100"
                      >
                        <option value="System">System</option>
                        {objectNames.map((n) => (
                          <option key={n} value={n}>
                            {formatObjectLabel(n)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={row.action}
                        onChange={(e) =>
                          setBuilderActions((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, action: e.target.value, extraArg: '' } : it
                            )
                          )
                        }
                        className="flex-1 min-w-[140px] bg-gray-900 border border-blue-500/40 rounded px-2 py-1 text-xs text-blue-200"
                      >
                        {RETSCRIPT_ACTION_SPECS.map((a) => (
                          <option key={a.name} value={a.name}>
                            {a.name} ({a.labelEs})
                          </option>
                        ))}
                      </select>
                      {extraOpts && extraOpts.items.length > 0 && (
                        <select
                          value={row.extraArg}
                          onChange={(e) =>
                            setBuilderActions((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, extraArg: e.target.value } : it))
                            )
                          }
                          className="bg-gray-900 border border-emerald-500/40 rounded px-2 py-1 text-xs text-emerald-200 max-w-[140px]"
                        >
                          <option value="">-- {extraOpts.label} --</option>
                          {extraOpts.items.map((item) => (
                            <option key={item} value={item}>
                              {item}
                            </option>
                          ))}
                        </select>
                      )}
                      {builderActions.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBuilderActions((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="px-1.5 py-0.5 rounded bg-red-950 hover:bg-red-800 text-xs text-red-300 font-bold"
                          title="Quitar acción"
                        >
                          &times;
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace: Left Snippets/Project Sidebar + Right Code Editor */}
      <div className="flex-grow min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Sidebar */}
        <aside className="lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-gray-800 bg-[#131318] flex flex-col max-h-[34vh] lg:max-h-full overflow-hidden">
          <div className="p-2.5 border-b border-gray-800 space-y-2 shrink-0">
            <div className="flex bg-gray-900 p-0.5 rounded-lg border border-gray-800">
              <button
                type="button"
                onClick={() => setSidebarTab('snippets')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-bold rounded-md transition-colors ${
                  sidebarTab === 'snippets'
                    ? 'bg-cyan-600 text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <BookOpen size={13} />
                Snippets
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('project')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-bold rounded-md transition-colors ${
                  sidebarTab === 'project'
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <FolderKanban size={13} />
                Proyecto
              </button>
            </div>

            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  sidebarTab === 'snippets'
                    ? 'Buscar condición o acción...'
                    : 'Buscar objeto, animación, música...'
                }
                className="w-full bg-black/50 border border-gray-800 rounded-md pl-8 pr-2.5 py-1.5 text-xs text-gray-200 placeholder:text-gray-500 focus:outline-none focus:border-cyan-500/60"
              />
            </div>

            {sidebarTab === 'snippets' && (
              <div className="flex gap-1 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setSnippetKindFilter('all')}
                  className={`flex-1 py-1 rounded border ${
                    snippetKindFilter === 'all'
                      ? 'bg-gray-800 border-gray-600 text-white'
                      : 'border-gray-800 text-gray-400 hover:text-gray-200'
                  }`}
                >
                  Todos ({filteredTriggers.length + filteredActions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSnippetKindFilter('trigger')}
                  className={`flex-1 py-1 rounded border ${
                    snippetKindFilter === 'trigger'
                      ? 'bg-red-950/60 border-red-500/50 text-red-200'
                      : 'border-gray-800 text-gray-400 hover:text-red-200'
                  }`}
                >
                  Si ({filteredTriggers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSnippetKindFilter('action')}
                  className={`flex-1 py-1 rounded border ${
                    snippetKindFilter === 'action'
                      ? 'bg-blue-950/60 border-blue-500/50 text-blue-200'
                      : 'border-gray-800 text-gray-400 hover:text-blue-200'
                  }`}
                >
                  = Acción ({filteredActions.length})
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
            {sidebarTab === 'snippets' ? (
              <>
                {(snippetKindFilter === 'all' || snippetKindFilter === 'trigger') && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-red-400 px-1">
                      Condiciones (Si ...)
                    </div>
                    {filteredTriggers.map((spec) => (
                      <button
                        key={`trig-${spec.name}`}
                        type="button"
                        onClick={() => handleInsertSpecSnippet(spec)}
                        className="w-full text-left p-2 rounded-md bg-red-950/20 hover:bg-red-900/35 border border-red-900/40 hover:border-red-500/50 transition-colors group"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-mono font-bold text-red-200 group-hover:text-white truncate">
                            {spec.name}
                          </span>
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 shrink-0">
                            {spec.is3D ? '3D · SI' : 'SI'}
                          </span>
                        </div>
                        <div className="text-[11px] text-gray-400 truncate">{spec.labelEs}</div>
                      </button>
                    ))}
                  </div>
                )}

                {(snippetKindFilter === 'all' || snippetKindFilter === 'action') && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-400 px-1">
                      Acciones (= ...)
                    </div>
                    {filteredActions.map((spec) => (
                      <button
                        key={`act-${spec.name}`}
                        type="button"
                        onClick={() => handleInsertSpecSnippet(spec)}
                        className="w-full text-left p-2 rounded-md bg-blue-950/20 hover:bg-blue-900/35 border border-blue-900/40 hover:border-blue-500/50 transition-colors group"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-mono font-bold text-blue-200 group-hover:text-white truncate">
                            {spec.name}
                          </span>
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 shrink-0">
                            {spec.is3D ? '3D · =' : '='}
                          </span>
                        </div>
                        <div className="text-[11px] text-gray-400 truncate">{spec.labelEs}</div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-3">
                {/* Scene Objects */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-300">
                    <Layers size={12} /> Objetos de Escena ({sceneObjectNames.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sceneObjectNames
                      .filter((n) => !searchQuery || n.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => insertTextAtCursor(isCursorInsideQuotes() ? name : `${name}.`)}
                          className="px-2 py-1 rounded bg-indigo-950/50 hover:bg-indigo-600 border border-indigo-700/50 text-xs font-mono text-indigo-100 transition-colors"
                        >
                          {name}
                        </button>
                      ))}
                    {sceneObjectNames.length === 0 && (
                      <span className="text-[11px] text-gray-500 italic">Sin objetos en escena</span>
                    )}
                  </div>
                </div>

                {/* Global Objects */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-teal-300">
                    <Globe size={12} /> Objetos Globales ({globalObjectNames.length})
                  </div>
                  <div className="space-y-1">
                    {globalObjectNames
                      .filter((n) => !searchQuery || n.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((name) => (
                        <div
                          key={`global-${name}`}
                          className="p-1.5 rounded bg-teal-950/25 border border-teal-700/40 flex items-center justify-between gap-1"
                        >
                          <button
                            type="button"
                            onClick={() => insertTextAtCursor(isCursorInsideQuotes() ? name : `${name}.`)}
                            className="text-left text-xs font-mono text-teal-100 hover:text-white truncate px-1 flex-1"
                            title="Insertar referencia al objeto global"
                          >
                            🌐 {name}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              insertTextAtCursor(
                                isCursorInsideQuotes()
                                  ? name
                                  : scene?.sceneMode === '3d'
                                  ? `System.CreateObject3D("${name}", 0, 1, 0)`
                                  : `System.CreateObject("${name}", 200, 200)`
                              )
                            }
                            className="px-1.5 py-0.5 rounded bg-teal-700/40 hover:bg-teal-600 text-[10px] font-bold text-teal-100 shrink-0"
                            title="Insertar acción para crear este objeto global"
                          >
                            + Spawn
                          </button>
                        </div>
                      ))}
                    {globalObjectNames.length === 0 && (
                      <span className="text-[11px] text-gray-500 italic">Sin objetos globales creados</span>
                    )}
                  </div>
                </div>

                {/* 2D Animations */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-purple-300">
                    <Film size={12} /> Animaciones 2D ({animations.length})
                  </div>
                  <div className="space-y-1">
                    {animations
                      .filter((a) => !searchQuery || a.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((anim) => (
                        <button
                          key={anim.id}
                          type="button"
                          onClick={() => {
                            if (isCursorInsideQuotes()) {
                              insertTextAtCursor(anim.name);
                            } else {
                              const actor = objectNames[0] || 'Player';
                              insertTextAtCursor(`${actor}.PlayAnimation("${anim.name}")`);
                            }
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded bg-purple-950/30 hover:bg-purple-900/50 border border-purple-700/40 text-xs text-purple-200 flex items-center justify-between"
                        >
                          <span className="font-mono truncate">{anim.name}</span>
                          <span className="text-[10px] text-purple-400 shrink-0">PlayAnimation</span>
                        </button>
                      ))}
                    {animations.length === 0 && (
                      <span className="text-[11px] text-gray-500 italic">Sin animaciones 2D</span>
                    )}
                  </div>
                </div>

                {/* 3D Pose Animations */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                    <Clapperboard size={12} /> Animaciones 3D ({poseAnimations.length})
                  </div>
                  <div className="space-y-1">
                    {poseAnimations
                      .filter((p) => !searchQuery || p.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((pose) => (
                        <button
                          key={pose.id}
                          type="button"
                          onClick={() => {
                            if (isCursorInsideQuotes()) {
                              insertTextAtCursor(pose.name);
                            } else {
                              const actor = objectNames[0] || 'Player';
                              insertTextAtCursor(`${actor}.PlayAnimation3D("${pose.name}", "", "default", 1)`);
                            }
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded bg-emerald-950/30 hover:bg-emerald-900/50 border border-emerald-700/40 text-xs text-emerald-200 flex items-center justify-between"
                        >
                          <span className="font-mono truncate">{pose.name}</span>
                          <span className="text-[10px] text-emerald-400 shrink-0">PlayAnimation3D</span>
                        </button>
                      ))}
                    {poseAnimations.length === 0 && (
                      <span className="text-[11px] text-gray-500 italic">Sin animaciones 3D</span>
                    )}
                  </div>
                </div>

                {/* Audio & Music */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                    <Music size={12} /> Música y Sonidos ({audioAssets.length})
                  </div>
                  <div className="space-y-1">
                    {audioAssets
                      .filter((a) => !searchQuery || a.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((aud) => (
                        <div
                          key={aud.id}
                          className="p-1.5 rounded bg-amber-950/20 border border-amber-700/40 flex items-center justify-between gap-1"
                        >
                          <span className="text-xs font-mono text-amber-100 truncate px-1">{aud.name}</span>
                          <div className="flex gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                insertTextAtCursor(
                                  isCursorInsideQuotes()
                                    ? aud.name
                                    : `System.SetBackgroundMusic("${aud.name}", true)`
                                )
                              }
                              className="px-1.5 py-0.5 rounded bg-amber-600/40 hover:bg-amber-600 text-[10px] font-bold text-amber-100 flex items-center gap-0.5"
                              title="Insertar como música de fondo"
                            >
                              <Music size={10} /> Música
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                insertTextAtCursor(
                                  isCursorInsideQuotes()
                                    ? aud.name
                                    : `System.PlaySound("${aud.name}", false)`
                                )
                              }
                              className="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-amber-700 text-[10px] font-bold text-gray-200 flex items-center gap-0.5"
                              title="Insertar como efecto de sonido"
                            >
                              <Volume2 size={10} /> SFX
                            </button>
                          </div>
                        </div>
                      ))}
                    {audioAssets.length === 0 && (
                      <span className="text-[11px] text-gray-500 italic">Sin archivos de audio/música</span>
                    )}
                  </div>
                </div>

                {/* Global Variables */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-cyan-300">
                    <Globe size={12} /> Variables Globales ({globalVariables.length})
                  </div>
                  <div className="space-y-1">
                    {globalVariables
                      .filter((v) => !searchQuery || v.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((v, i) => (
                        <div
                          key={`${v.name}-${i}`}
                          className="p-1.5 rounded bg-cyan-950/20 border border-cyan-800/40 flex items-center justify-between gap-1"
                        >
                          <span className="text-xs font-mono text-cyan-200 truncate px-1">
                            {v.name} = {String(v.value)}
                          </span>
                          <div className="flex gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                insertTextAtCursor(
                                  isCursorInsideQuotes()
                                    ? v.name
                                    : `System.CompareVariable("${v.name}", "==", ${typeof v.value === 'number' ? v.value : `"${v.value}"`})`
                                )
                              }
                              className="px-1.5 py-0.5 rounded bg-red-900/50 hover:bg-red-700 text-[10px] text-red-100"
                            >
                              Si
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                insertTextAtCursor(
                                  isCursorInsideQuotes()
                                    ? v.name
                                    : `System.AddToVariable("${v.name}", 1)`
                                )
                              }
                              className="px-1.5 py-0.5 rounded bg-blue-900/50 hover:bg-blue-700 text-[10px] text-blue-100"
                            >
                              +1
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Scenes */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-gray-300">
                    <FileCode2 size={12} /> Escenas ({allScenes.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {allScenes
                      .filter((sc) => !searchQuery || sc.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() =>
                            insertTextAtCursor(
                              isCursorInsideQuotes() ? sc.name : `System.GoToScene("${sc.name}")`
                            )
                          }
                          className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 border border-gray-700 text-xs font-mono text-gray-200"
                        >
                          {sc.name}
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Right Code Editor + Live Diagnostics */}
        <section className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[#0a0a0e]">
          {/* Autocomplete Strip */}
          {autocompleteSuggestions.length > 0 && (
            <div className="px-3 py-1.5 bg-[#151824] border-b border-cyan-500/30 flex items-center gap-1.5 overflow-x-auto shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 shrink-0">
                Autocompletar:
              </span>
              {autocompleteSuggestions.map((sug) => (
                <button
                  key={sug.id}
                  type="button"
                  onClick={() => insertTextAtCursor(sug.insertText, sug.replacePrefixLength)}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-gray-900 hover:bg-cyan-700 border border-gray-700 text-xs shrink-0 transition-colors"
                >
                  <span className="font-mono font-bold text-white">{sug.label}</span>
                  <span className="text-[10px] text-gray-400">({sug.detail})</span>
                </button>
              ))}
            </div>
          )}

          {/* Code Editor with Line Gutter */}
          <div className="flex-1 min-h-0 flex relative overflow-hidden">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-12 py-3 px-2 bg-[#101016] border-r border-gray-800/80 text-right font-mono text-xs leading-6 text-gray-500 select-none overflow-hidden shrink-0"
            >
              {lines.map((_, idx) => {
                const lineNum = idx + 1;
                const hasError = parseResult.errors.some((e) => e.line === lineNum);
                return (
                  <div
                    key={lineNum}
                    className={hasError ? 'text-red-400 font-bold bg-red-950/40 rounded px-1' : ''}
                  >
                    {lineNum}
                  </div>
                );
              })}
            </div>

            <textarea
              ref={textareaRef}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setIsDirty(true);
                setCursorPos(e.target.selectionStart);
              }}
              onClick={updateCursorFromRef}
              onKeyUp={updateCursorFromRef}
              onKeyDown={handleTextareaKeyDown}
              onScroll={(e) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              placeholder={`RetFunction MiEvento {\n  Si System.OnKeyPress("space") = Player.ForceJump(420).\n}`}
              className="flex-1 w-full h-full p-3 bg-[#0a0a0e] text-gray-100 font-mono text-xs sm:text-[13px] leading-6 resize-none focus:outline-none overflow-auto whitespace-pre"
            />
          </div>

          {/* Diagnostics & Compiled Functions Footer */}
          <div className="border-t border-gray-800 bg-[#121218] p-3 space-y-2 max-h-44 overflow-y-auto shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-xs">
                {parseResult.errors.length === 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 font-bold">
                    <CheckCircle2 size={14} />
                    Sintaxis RetScript válida ({parseResult.functions.length} RetFunction · {parseResult.events.length} reglas)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-red-400 font-bold">
                    <AlertTriangle size={14} />
                    {parseResult.errors.length} {parseResult.errors.length === 1 ? 'error' : 'errores'} encontrados
                  </span>
                )}
                {isDirty && (
                  <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                    Cambios sin aplicar (Ctrl+Enter para aplicar)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {parseResult.functions.map((fn, idx) => (
                  <button
                    key={`${fn.name}-${idx}`}
                    type="button"
                    onClick={() => jumpToLine(fn.line)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors ${
                      fn.dimension === '3D'
                        ? 'bg-emerald-950/50 border-emerald-600/40 text-emerald-300 hover:bg-emerald-900/60'
                        : 'bg-cyan-950/50 border-cyan-600/40 text-cyan-300 hover:bg-cyan-900/60'
                    }`}
                  >
                    RetFunction {fn.name} ({fn.ruleCount})
                  </button>
                ))}
              </div>
            </div>

            {parseResult.errors.length > 0 && (
              <div className="space-y-1">
                {parseResult.errors.map((err, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => jumpToLine(err.line)}
                    className="w-full text-left px-2.5 py-1.5 rounded bg-red-950/40 hover:bg-red-900/50 border border-red-500/40 text-xs text-red-200 flex items-center gap-2"
                  >
                    <span className="font-mono font-bold text-red-400 shrink-0">
                      Línea {err.line}:{err.column}
                    </span>
                    <span>{err.message}</span>
                  </button>
                ))}
              </div>
            )}

            {parseResult.warnings.length > 0 && (
              <div className="space-y-1">
                {parseResult.warnings.map((w, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => jumpToLine(w.line)}
                    className="w-full text-left px-2.5 py-1 rounded bg-amber-950/30 border border-amber-600/30 text-[11px] text-amber-200 flex items-center gap-2"
                  >
                    <span className="font-mono font-bold text-amber-400 shrink-0">
                      Línea {w.line}
                    </span>
                    <span>{w.message}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default RetScriptEditor;
