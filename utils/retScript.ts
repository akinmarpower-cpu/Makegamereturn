import type {
  Action,
  Animation,
  Condition,
  GameAsset,
  GameEvent,
  PoseAnimation,
  Scene,
  Variable,
} from '../types';

export interface RetScriptContext {
  scene?: Scene;
  allScenes: Scene[];
  animations: Animation[];
  poseAnimations: PoseAnimation[];
  assets: GameAsset[];
  globalObjectsNames: string[];
  globalVariables: Variable[];
}

export interface RetScriptSpec {
  kind: 'trigger' | 'action';
  name: string;
  labelEs: string;
  category: string;
  defaultObject: 'System' | 'Actor';
  paramKeys: string[];
  needsTarget?: boolean;
  is3D?: boolean;
  aliases?: string[];
  defaultParams?: Record<string, any>;
  description: string;
}

export interface RetScriptDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface RetScriptParseResult {
  events: GameEvent[];
  errors: RetScriptDiagnostic[];
  warnings: RetScriptDiagnostic[];
  functions: {
    name: string;
    line: number;
    ruleCount: number;
    dimension: '2D' | '3D';
  }[];
}

export interface RetScriptFunctionTemplate {
  id: string;
  title: string;
  description: string;
  category: '2D' | '3D' | 'Audio' | 'Animación' | 'Sistema';
  buildCode: (ctx: RetScriptContext, customName?: string) => string;
}

export const RETSCRIPT_TRIGGER_SPECS: RetScriptSpec[] = [
  // Core
  { kind: 'trigger', name: 'OnStart', labelEs: 'Al Iniciar Escena', category: 'Core', defaultObject: 'System', paramKeys: [], aliases: ['AlIniciar', 'Inicio', 'Start'], description: 'Se ejecuta una vez al iniciar la escena.' },
  { kind: 'trigger', name: 'Always', labelEs: 'Cada Frame (Siempre)', category: 'Core', defaultObject: 'System', paramKeys: [], aliases: ['Siempre', 'CadaFrame', 'OnUpdate', 'Update'], description: 'Se evalúa continuamente en cada frame.' },

  // 3D
  { kind: 'trigger', name: 'OnObjectClicked3D', labelEs: 'Al Hacer Clic/Toque 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: [], is3D: true, aliases: ['AlClic3D', 'Clic3D'], description: 'Al pulsar sobre este objeto en una escena 3D.' },
  { kind: 'trigger', name: 'Distance3DLessThan', labelEs: 'Distancia 3D Menor Que', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['target', 'distance'], needsTarget: true, is3D: true, defaultParams: { distance: 3 }, aliases: ['Distancia3DMenorQue', 'Distancia3D'], description: 'Cuando la distancia 3D al objetivo es menor al valor indicado.' },
  { kind: 'trigger', name: 'IsGrounded3D', labelEs: 'Está en el Suelo 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: [], is3D: true, aliases: ['EnSuelo3D', 'TocaSuelo3D'], description: 'Verdadero mientras el objeto 3D toca el suelo.' },

  // Input
  { kind: 'trigger', name: 'OnKeyPress', labelEs: 'Al Pulsar Tecla', category: 'Entrada', defaultObject: 'System', paramKeys: ['key'], defaultParams: { key: 'space' }, aliases: ['AlPulsarTecla', 'TeclaPulsada', 'KeyPress'], description: 'Al presionar una tecla (ej: "space", "w", "a", "enter").' },
  { kind: 'trigger', name: 'OnKeyRelease', labelEs: 'Al Soltar Tecla', category: 'Entrada', defaultObject: 'System', paramKeys: ['key'], defaultParams: { key: 'space' }, aliases: ['AlSoltarTecla', 'KeyRelease'], description: 'Al soltar una tecla específica.' },
  { kind: 'trigger', name: 'OnAnyKeyPress', labelEs: 'Al Pulsar Cualquier Tecla', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['CualquierTecla'], description: 'Al presionar cualquier tecla.' },
  { kind: 'trigger', name: 'OnAnyKeyRelease', labelEs: 'Al Soltar Cualquier Tecla', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['SoltarCualquierTecla'], description: 'Al soltar cualquier tecla.' },
  { kind: 'trigger', name: 'OnObjectClicked', labelEs: 'Al Hacer Clic en Objeto', category: 'Entrada', defaultObject: 'Actor', paramKeys: [], aliases: ['OnClick', 'AlClic', 'AlTocar'], description: 'Al hacer clic o tocar el objeto en 2D.' },
  { kind: 'trigger', name: 'OnObjectReleased', labelEs: 'Al Soltar Objeto', category: 'Entrada', defaultObject: 'Actor', paramKeys: [], aliases: ['AlSoltarObjeto'], description: 'Al soltar el clic o arrastre sobre el objeto.' },
  { kind: 'trigger', name: 'OnInteract', labelEs: 'Al Interactuar [E]', category: 'Entrada', defaultObject: 'Actor', paramKeys: [], aliases: ['AlInteractuar', 'Interactuar'], description: 'Al pulsar la tecla de interacción cerca del objeto.' },
  { kind: 'trigger', name: 'OnJoystickMove', labelEs: 'Al Mover Joystick', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['MoverJoystick'], description: 'Cuando el joystick virtual se mueve en cualquier dirección.' },
  { kind: 'trigger', name: 'OnJoystickUp', labelEs: 'Joystick Arriba', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['JoystickArriba'], description: 'Cuando el joystick apunta hacia arriba.' },
  { kind: 'trigger', name: 'OnJoystickDown', labelEs: 'Joystick Abajo', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['JoystickAbajo'], description: 'Cuando el joystick apunta hacia abajo.' },
  { kind: 'trigger', name: 'OnJoystickLeft', labelEs: 'Joystick Izquierda', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['JoystickIzquierda'], description: 'Cuando el joystick apunta a la izquierda.' },
  { kind: 'trigger', name: 'OnJoystickRight', labelEs: 'Joystick Derecha', category: 'Entrada', defaultObject: 'System', paramKeys: [], aliases: ['JoystickDerecha'], description: 'Cuando el joystick apunta a la derecha.' },
  { kind: 'trigger', name: 'OnButtonDown', labelEs: 'Botón Gamepad Pulsado', category: 'Entrada', defaultObject: 'System', paramKeys: ['buttonName'], defaultParams: { buttonName: 'A' }, aliases: ['BotonPulsado'], description: 'Al pulsar un botón de mando.' },
  { kind: 'trigger', name: 'OnButtonUp', labelEs: 'Botón Gamepad Soltado', category: 'Entrada', defaultObject: 'System', paramKeys: ['buttonName'], defaultParams: { buttonName: 'A' }, aliases: ['BotonSoltado'], description: 'Al soltar un botón de mando.' },
  { kind: 'trigger', name: 'OnTriggerDown', labelEs: 'Gatillo Gamepad Pulsado', category: 'Entrada', defaultObject: 'System', paramKeys: ['triggerName'], defaultParams: { triggerName: 'RT' }, aliases: ['GatilloPulsado'], description: 'Al pulsar un gatillo del mando.' },
  { kind: 'trigger', name: 'OnTriggerUp', labelEs: 'Gatillo Gamepad Soltado', category: 'Entrada', defaultObject: 'System', paramKeys: ['triggerName'], defaultParams: { triggerName: 'RT' }, aliases: ['GatilloSoltado'], description: 'Al soltar un gatillo del mando.' },
  { kind: 'trigger', name: 'OnConsoleCommand', labelEs: 'Al Recibir Comando Consola', category: 'Entrada', defaultObject: 'System', paramKeys: ['command'], defaultParams: { command: 'help' }, aliases: ['ComandoConsola'], description: 'Cuando el jugador introduce un comando en la consola.' },

  // Collisions
  { kind: 'trigger', name: 'OnCollisionWith', labelEs: 'Al Chocar Con', category: 'Colisiones', defaultObject: 'Actor', paramKeys: ['target'], needsTarget: true, aliases: ['AlChocarCon', 'ColisionCon', 'ChocarCon'], description: 'Cuando este objeto colisiona con otro objeto (usa "*" para cualquiera).' },
  { kind: 'trigger', name: 'OnVerticalCollision', labelEs: 'Colisión Vertical Con', category: 'Colisiones', defaultObject: 'Actor', paramKeys: ['target', 'side'], needsTarget: true, defaultParams: { side: 'any' }, aliases: ['ColisionVertical'], description: 'Colisión vertical con otro objeto (lado opcional: "any", "top" encima o "bottom" debajo).' },
  { kind: 'trigger', name: 'OnHorizontalCollision', labelEs: 'Colisión Horizontal Con', category: 'Colisiones', defaultObject: 'Actor', paramKeys: ['target', 'side'], needsTarget: true, defaultParams: { side: 'any' }, aliases: ['ColisionHorizontal'], description: 'Colisión horizontal lateral con otro objeto (lado opcional: "any", "left" izq. o "right" der.).' },

  // Object States
  { kind: 'trigger', name: 'IsIdle', labelEs: 'Está Quieto (Idle)', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['EstaQuieto', 'Quieto'], description: 'Cuando el objeto no se está moviendo.' },
  { kind: 'trigger', name: 'IsRunning', labelEs: 'Está Corriendo', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['EstaCorriendo', 'Corriendo'], description: 'Cuando el objeto corre.' },
  { kind: 'trigger', name: 'IsJumping', labelEs: 'Está Saltando', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['EstaSaltando', 'Saltando'], description: 'Mientras el objeto asciende en un salto.' },
  { kind: 'trigger', name: 'IsFalling', labelEs: 'Está Cayendo', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['EstaCayendo', 'Cayendo'], description: 'Mientras el objeto cae.' },
  { kind: 'trigger', name: 'IsOnGround', labelEs: 'Está en el Suelo', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['EnSuelo', 'TocaSuelo'], description: 'Cuando el objeto apoya sobre una superficie sólida.' },
  { kind: 'trigger', name: 'IsMoving', labelEs: 'Se Está Moviendo', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['EstaMoviendo', 'Moviendo'], description: 'Mientras el objeto tiene velocidad de movimiento.' },
  { kind: 'trigger', name: 'OnAttack', labelEs: 'Al Atacar', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['AlAtacar', 'Atacando'], description: 'Cuando el objeto realiza un ataque.' },
  { kind: 'trigger', name: 'OnHealthDepleted', labelEs: 'Salud Agotada (HP <= 0)', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['SaludAgotada', 'SinVida'], description: 'Cuando la vida del objeto llega a 0.' },
  { kind: 'trigger', name: 'IsClimbing', labelEs: 'Subiendo Escalera', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['Escalando'], description: 'Mientras sube por una escalera.' },
  { kind: 'trigger', name: 'IsLookingLeft', labelEs: 'Mirando a la Izquierda', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['MirandoIzquierda'], description: 'Cuando la dirección del objeto es izquierda.' },
  { kind: 'trigger', name: 'IsLookingRight', labelEs: 'Mirando a la Derecha', category: 'Estado', defaultObject: 'Actor', paramKeys: [], aliases: ['MirandoDerecha'], description: 'Cuando la dirección del objeto es derecha.' },

  // System
  { kind: 'trigger', name: 'IsMobile', labelEs: 'Es Dispositivo Móvil', category: 'Sistema', defaultObject: 'System', paramKeys: [], aliases: ['EsMovil'], description: 'Verdadero si se ejecuta en un dispositivo táctil/móvil.' },
  { kind: 'trigger', name: 'IsPC', labelEs: 'Es PC', category: 'Sistema', defaultObject: 'System', paramKeys: [], aliases: ['EsComputadora'], description: 'Verdadero si se ejecuta en ordenador.' },
  { kind: 'trigger', name: 'IsSceneUnlocked', labelEs: 'Escena Desbloqueada', category: 'Sistema', defaultObject: 'System', paramKeys: ['sceneName'], aliases: ['EscenaDesbloqueada'], description: 'Comprueba si una escena está desbloqueada.' },

  // Variables & Stats
  { kind: 'trigger', name: 'CompareVariable', labelEs: 'Comparar Variable Global', category: 'Variables', defaultObject: 'System', paramKeys: ['variable', 'operator', 'value'], defaultParams: { variable: 'score', operator: '==', value: '10' }, aliases: ['CompararVariable', 'Variable'], description: 'Compara una variable global con un valor (==, !=, >, <, >=, <=).' },
  { kind: 'trigger', name: 'CompareBooleanVariable', labelEs: 'Comparar Booleana Global', category: 'Variables', defaultObject: 'System', paramKeys: ['variable', 'valueBoolean'], defaultParams: { variable: 'flag', valueBoolean: true }, aliases: ['CompararBooleana', 'VariableBooleana'], description: 'Comprueba si una variable booleana global es true/false.' },
  { kind: 'trigger', name: 'CompareObjectVariable', labelEs: 'Comparar Variable de Objeto', category: 'Variables', defaultObject: 'Actor', paramKeys: ['variable', 'operator', 'value'], defaultParams: { variable: 'estado', operator: '==', value: '1' }, aliases: ['CompararVariableObjeto'], description: 'Compara una variable local del objeto.' },
  { kind: 'trigger', name: 'CompareObjectBooleanVariable', labelEs: 'Comparar Booleana de Objeto', category: 'Variables', defaultObject: 'Actor', paramKeys: ['variable', 'valueBoolean'], defaultParams: { variable: 'activo', valueBoolean: true }, aliases: ['CompararBooleanaObjeto'], description: 'Comprueba si una variable booleana del objeto es true/false.' },
  { kind: 'trigger', name: 'CompareStat', labelEs: 'Comparar Estadística (HP/Ataque)', category: 'Variables', defaultObject: 'Actor', paramKeys: ['stat', 'operator', 'value'], defaultParams: { stat: 'hp', operator: '<=', value: '0' }, aliases: ['CompararStat'], description: 'Compara hp, maxHp o attack del objeto.' },

  // Time
  { kind: 'trigger', name: 'OnTimerElapsed', labelEs: 'Al Finalizar Temporizador', category: 'Tiempo', defaultObject: 'System', paramKeys: ['timerName'], defaultParams: { timerName: 'miTimer' }, aliases: ['AlTerminarTimer', 'Timer'], description: 'Se dispara cuando finaliza un temporizador con ese nombre.' },
  { kind: 'trigger', name: 'EveryXSeconds', labelEs: 'Cada X Segundos', category: 'Tiempo', defaultObject: 'System', paramKeys: ['interval'], defaultParams: { interval: 1 }, aliases: ['CadaSegundos', 'Intervalo'], description: 'Se ejecuta repetidamente cada X segundos.' },

  // UI & Audio & Network
  { kind: 'trigger', name: 'OnDialogueEnd', labelEs: 'Al Terminar Diálogo', category: 'UI', defaultObject: 'System', paramKeys: [], aliases: ['AlTerminarDialogo'], description: 'Se ejecuta al cerrarse el diálogo activo.' },
  { kind: 'trigger', name: 'IsUILayerVisible', labelEs: 'Capa de UI Visible', category: 'UI', defaultObject: 'System', paramKeys: ['uiLayerName'], defaultParams: { uiLayerName: 'HUD' }, aliases: ['CapaUIVisible', 'CapaVisible'], description: 'Verdadero si la capa de UI indicada está visible.' },
  { kind: 'trigger', name: 'IsMusicPlaying', labelEs: 'Música Sonando', category: 'Audio', defaultObject: 'System', paramKeys: [], aliases: ['MusicaSonando'], description: 'Verdadero si la música de fondo está sonando.' },
  { kind: 'trigger', name: 'OnMatchFound', labelEs: 'Partida Online Encontrada', category: 'Red', defaultObject: 'System', paramKeys: [], aliases: ['PartidaEncontrada'], description: 'Cuando se encuentra o crea una partida online.' },
  { kind: 'trigger', name: 'OnPlayerJoined', labelEs: 'Jugador se Une (1–8)', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot'], defaultParams: { playerSlot: 1 }, aliases: ['JugadorUnido', 'AlEntrarJugador'], description: 'Cuando entra Player 1..8 (usa 0 para cualquiera).' },
  { kind: 'trigger', name: 'IsPlayerJoined', labelEs: 'Jugador Activo en Escena', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot'], defaultParams: { playerSlot: 1 }, aliases: ['JugadorActivo'], description: 'Verdadero mientras el Player 1..8 haya entrado en la escena.' },
  { kind: 'trigger', name: 'OnPlayerControlAction', labelEs: 'Control de Jugador (1–8)', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot', 'controlAction'], defaultParams: { playerSlot: 1, controlAction: 'jump' }, aliases: ['ControlJugador', 'AccionJugador'], description: 'Cuando el Player 1..8 pulsa su tecla configurada (left, right, up, down, jump, attack, run).' },
  { kind: 'trigger', name: 'OnPlayerLeft', labelEs: 'Jugador Sale', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot'], defaultParams: { playerSlot: 1 }, aliases: ['JugadorSalio', 'AlSalirJugador'], description: 'Cuando sale un jugador de la escena.' },
  { kind: 'trigger', name: 'OnReceiveNetworkMessage', labelEs: 'Al Recibir Mensaje de Red', category: 'Red', defaultObject: 'System', paramKeys: ['message'], defaultParams: { message: 'ping' }, aliases: ['MensajeRed'], description: 'Al recibir un mensaje de red.' },
  { kind: 'trigger', name: 'OnTeamCollision', labelEs: 'Al Colisionar con Equipo', category: 'Equipos', defaultObject: 'Actor', paramKeys: ['teamName'], defaultParams: { teamName: 'Enemigo' }, aliases: ['AlChocarEquipo', 'ColisionEquipo'], description: 'Cuando el objeto choca con otro objeto del equipo indicado.' },
  { kind: 'trigger', name: 'IsInTeam', labelEs: '¿Pertenece al Equipo?', category: 'Equipos', defaultObject: 'Actor', paramKeys: ['teamName'], defaultParams: { teamName: 'Jugador' }, aliases: ['EnEquipo', 'EsEquipo'], description: 'Verdadero si el objeto pertenece al equipo o rol indicado.' },
  { kind: 'trigger', name: 'IsInvincible', labelEs: '¿Es Invencible?', category: 'Equipos', defaultObject: 'Actor', paramKeys: [], aliases: ['EsInvencible'], description: 'Verdadero si el objeto tiene invencibilidad activa.' },
];

export const RETSCRIPT_ACTION_SPECS: RetScriptSpec[] = [
  // 3D
  { kind: 'action', name: 'SetPosition3D', labelEs: 'Fijar Posición 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['x3d', 'y3d', 'z3d'], is3D: true, defaultParams: { x3d: 0, y3d: 1, z3d: 0 }, aliases: ['Posicion3D'], description: 'Coloca el objeto 3D en (X, Y, Z).' },
  { kind: 'action', name: 'Move3D', labelEs: 'Mover 3D (dX, dY, dZ)', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['dx', 'dy', 'dz'], is3D: true, defaultParams: { dx: 2, dy: 0, dz: 0 }, aliases: ['Mover3D'], description: 'Desplaza el objeto en el espacio 3D.' },
  { kind: 'action', name: 'Rotate3D', labelEs: 'Rotar 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['rx', 'ry', 'rz'], is3D: true, defaultParams: { rx: 0, ry: 45, rz: 0 }, aliases: ['Rotar3D'], description: 'Rota el objeto 3D en grados (X, Y, Z).' },
  { kind: 'action', name: 'RotateContinuously3D', labelEs: 'Rotar Continuo 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['axis3d', 'speed'], is3D: true, defaultParams: { axis3d: 'y', speed: 120 }, aliases: ['RotarContinuo3D'], description: 'Gira continuamente sobre un eje 3D (x, y, z).' },
  { kind: 'action', name: 'Scale3D', labelEs: 'Escala 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['sx', 'sy', 'sz'], is3D: true, defaultParams: { sx: 1.2, sy: 1.2, sz: 1.2 }, aliases: ['Escala3D'], description: 'Escala el objeto 3D.' },
  { kind: 'action', name: 'ForceJump3D', labelEs: 'Forzar Salto 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['jumpForce'], is3D: true, defaultParams: { jumpForce: 7 }, aliases: ['Saltar3D'], description: 'Impulsa hacia arriba en 3D.' },
  { kind: 'action', name: 'ApplyImpulse3D', labelEs: 'Aplicar Impulso 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['ix', 'iy', 'iz'], is3D: true, defaultParams: { ix: 0, iy: 6, iz: -4 }, aliases: ['Impulso3D'], description: 'Aplica impulso físico 3D.' },
  { kind: 'action', name: 'SetShape3D', labelEs: 'Cambiar Forma 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['shape3D'], is3D: true, defaultParams: { shape3D: 'sphere' }, aliases: ['Forma3D'], description: 'Cambia la geometría 3D (box, sphere, character, etc.).' },
  { kind: 'action', name: 'SetColor3D', labelEs: 'Color y Emisión 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['color', 'emissiveColor', 'emissiveIntensity'], is3D: true, defaultParams: { color: '#38bdf8', emissiveColor: '#000000', emissiveIntensity: 0 }, aliases: ['Color3D'], description: 'Establece el color y brillo emisivo 3D.' },
  { kind: 'action', name: 'SetModel3D', labelEs: 'Cambiar Modelo 3D (.glb)', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['modelUrl'], is3D: true, aliases: ['Modelo3D'], description: 'Asigna un modelo 3D del proyecto o forma básica.' },
  { kind: 'action', name: 'SetCamera3DMode', labelEs: 'Modo Cámara 3D', category: 'Bloques 3D', defaultObject: 'System', paramKeys: ['cameraMode', 'targetObjectName'], is3D: true, defaultParams: { cameraMode: 'thirdPerson' }, aliases: ['Camara3D'], description: 'Cambia modo de cámara 3D (thirdPerson, firstPerson, isometric, topDown3D, freeOrbit).' },
  { kind: 'action', name: 'SetCamera3DOffset', labelEs: 'Offset Cámara 3D', category: 'Bloques 3D', defaultObject: 'System', paramKeys: ['cx', 'cy', 'cz'], is3D: true, defaultParams: { cx: 0, cy: 5, cz: 9 }, aliases: ['OffsetCamara3D'], description: 'Ajusta el desplazamiento de la cámara 3D.' },
  { kind: 'action', name: 'SetCamera3DMovement', labelEs: 'Movimiento Cámara 3D', category: 'Bloques 3D', defaultObject: 'System', paramKeys: ['enabled'], is3D: true, defaultParams: { enabled: true }, aliases: ['MoverCamara3D'], description: 'Activa o desactiva la órbita manual de cámara 3D.' },
  { kind: 'action', name: 'LookAtObject3D', labelEs: 'Mirar Hacia Objeto 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['targetObjectName'], is3D: true, aliases: ['MirarA3D'], description: 'Orienta el objeto 3D hacia otro.' },
  { kind: 'action', name: 'MoveTowards3D', labelEs: 'Mover Hacia Objeto 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['targetObjectName', 'speed'], is3D: true, defaultParams: { speed: 3.5 }, aliases: ['Perseguir3D'], description: 'Persigue otro objeto en 3D.' },
  { kind: 'action', name: 'CreateObject3D', labelEs: 'Crear Objeto en 3D', category: 'Bloques 3D', defaultObject: 'System', paramKeys: ['templateObjectName', 'x3d', 'y3d', 'z3d'], is3D: true, defaultParams: { x3d: 0, y3d: 1, z3d: 0 }, aliases: ['CrearObjeto3D'], description: 'Instancia un objeto/plantilla en 3D.' },
  { kind: 'action', name: 'Shoot3D', labelEs: 'Disparar Proyectil 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['damage', 'speed', 'color'], is3D: true, defaultParams: { damage: 20, speed: 14, color: '#facc15' }, aliases: ['Disparar3D'], description: 'Lanza un proyectil en 3D.' },
  { kind: 'action', name: 'SetLight3D', labelEs: 'Configurar Luz 3D', category: 'Bloques 3D', defaultObject: 'Actor', paramKeys: ['intensity', 'distance', 'color'], is3D: true, defaultParams: { intensity: 1.8, distance: 18, color: '#fef08a' }, aliases: ['Luz3D'], description: 'Ajusta luz 3D del objeto.' },
  { kind: 'action', name: 'SetFog3D', labelEs: 'Niebla 3D', category: 'Bloques 3D', defaultObject: 'System', paramKeys: ['enabled', 'color', 'density'], is3D: true, defaultParams: { enabled: true, color: '#0f172a', density: 0.025 }, aliases: ['Niebla3D'], description: 'Configura la niebla 3D de la escena.' },
  { kind: 'action', name: 'SetSkybox3D', labelEs: 'Skybox 3D', category: 'Bloques 3D', defaultObject: 'System', paramKeys: ['imageUrl'], is3D: true, aliases: ['Cielo3D'], description: 'Establece imagen de cielo/skybox 3D.' },
  { kind: 'action', name: 'PlayAnimation3D', labelEs: 'Reproducir Animación 3D', category: 'Animación', defaultObject: 'Actor', paramKeys: ['poseAnimationId', 'modelAnimName', 'loop3D', 'speed'], is3D: true, defaultParams: { loop3D: 'default', speed: 1 }, aliases: ['Animacion3D', 'ReproducirAnimacion3D'], description: 'Reproduce una PoseAnimation o clip GLB del proyecto.' },
  { kind: 'action', name: 'StopAnimation3D', labelEs: 'Detener Animación 3D', category: 'Animación', defaultObject: 'Actor', paramKeys: [], is3D: true, aliases: ['DetenerAnimacion3D'], description: 'Detiene la animación 3D activa.' },

  // Object
  { kind: 'action', name: 'Destroy', labelEs: 'Destruir Objeto', category: 'Objeto', defaultObject: 'Actor', paramKeys: [], aliases: ['Destruir', 'Eliminar'], description: 'Elimina el objeto de la escena.' },
  { kind: 'action', name: 'CreateObject', labelEs: 'Crear Objeto', category: 'Objeto', defaultObject: 'System', paramKeys: ['templateObjectName', 'x', 'y', 'relativeToObjectName', 'offsetX', 'offsetY'], defaultParams: { positionType: 'absolute', x: 100, y: 100 }, aliases: ['CrearObjeto', 'Instanciar'], description: 'Crea una copia de un objeto o plantilla.' },
  { kind: 'action', name: 'EnableBehavior', labelEs: 'Habilitar Comportamiento', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['behaviorName'], aliases: ['ActivarComportamiento'], description: 'Activa un comportamiento del objeto.' },
  { kind: 'action', name: 'DisableBehavior', labelEs: 'Deshabilitar Comportamiento', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['behaviorName'], aliases: ['DesactivarComportamiento'], description: 'Desactiva un comportamiento del objeto.' },
  { kind: 'action', name: 'SetObjectPosition', labelEs: 'Establecer Posición (X, Y)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['x', 'y'], defaultParams: { x: 200, y: 200 }, aliases: ['Posicionar', 'Posicion'], description: 'Mueve instantáneamente el objeto a (X, Y).' },
  { kind: 'action', name: 'TeleportToObject', labelEs: 'Teletransportar a Objeto', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['targetObjectName'], aliases: ['TeletransportarA'], description: 'Teletransporta el objeto a la posición de otro.' },
  { kind: 'action', name: 'MoveObject', labelEs: 'Mover en Dirección', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['direction', 'speed'], defaultParams: { direction: 'right', speed: 150 }, aliases: ['Mover'], description: 'Mueve el objeto en una dirección (right, left, up, down).' },
  { kind: 'action', name: 'RunAtSpeed', labelEs: 'Correr a Velocidad', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['speed', 'runMode'], defaultParams: { speed: 400, runMode: 'active' }, aliases: ['Correr'], description: 'Ajusta velocidad de carrera (active, onSprint, autoMove, stop).' },
  { kind: 'action', name: 'SetVelocityX', labelEs: 'Fijar Velocidad X', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['vx'], defaultParams: { vx: 200 }, aliases: ['VelocidadX'], description: 'Establece velocidad horizontal.' },
  { kind: 'action', name: 'SetVelocityY', labelEs: 'Fijar Velocidad Y', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['vy'], defaultParams: { vy: -300 }, aliases: ['VelocidadY'], description: 'Establece velocidad vertical.' },
  { kind: 'action', name: 'MoveTo', labelEs: 'Mover Suavemente A (X, Y)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['x', 'y', 'duration'], defaultParams: { x: 400, y: 300, duration: 1 }, aliases: ['MoverA'], description: 'Interpola la posición hasta (X, Y) en N segundos.' },
  { kind: 'action', name: 'OscillateObject', labelEs: 'Oscilar Objeto', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['axis', 'distance', 'speed'], defaultParams: { axis: 'x', distance: 50, speed: 2 }, aliases: ['Oscilar'], description: 'Movimiento oscilante en eje X o Y.' },
  { kind: 'action', name: 'OscillateScale', labelEs: 'Oscilar Tamaño', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['distance', 'speed'], defaultParams: { distance: 0.2, speed: 3 }, aliases: ['Latir'], description: 'Efecto latido en la escala.' },
  { kind: 'action', name: 'RotateContinuously', labelEs: 'Rotar Continuamente', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['speed'], defaultParams: { speed: 90 }, aliases: ['GirarContinuo'], description: 'Rota el objeto continuamente.' },
  { kind: 'action', name: 'RotateObject', labelEs: 'Rotar (Grados)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['rotation'], defaultParams: { rotation: 45 }, aliases: ['Rotar'], description: 'Fija el ángulo de rotación en grados.' },
  { kind: 'action', name: 'RotateTo', labelEs: 'Rotar A (Grados, Seg)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['rotation', 'duration'], defaultParams: { rotation: 90, duration: 0.5 }, aliases: ['RotarA'], description: 'Rota suavemente hacia un ángulo.' },
  { kind: 'action', name: 'ScaleObject', labelEs: 'Escalar (Multiplicar)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['scaleX', 'scaleY'], defaultParams: { scaleX: 1.5, scaleY: 1.5 }, aliases: ['Escalar'], description: 'Multiplica la escala del objeto.' },
  { kind: 'action', name: 'ScaleTo', labelEs: 'Escalar A (X, Y, Seg)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['scaleX', 'scaleY', 'duration'], defaultParams: { scaleX: 1.5, scaleY: 1.5, duration: 0.5 }, aliases: ['EscalarA'], description: 'Anima la escala hasta el tamaño indicado.' },
  { kind: 'action', name: 'SetScale', labelEs: 'Fijar Escala', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['scaleX', 'scaleY'], defaultParams: { scaleX: 1, scaleY: 1 }, aliases: ['FijarEscala'], description: 'Establece escala fija (X, Y).' },
  { kind: 'action', name: 'SetVisible', labelEs: 'Visibilidad (Estado)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['visible'], defaultParams: { visible: true }, aliases: ['Visible', 'MostrarOcultar'], description: 'Muestra (true/activo) u oculta (false/inactivo) el objeto.' },
  { kind: 'action', name: 'SetOpacity', labelEs: 'Opacidad (0..1)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['opacity'], defaultParams: { opacity: 0.5 }, aliases: ['Opacidad'], description: 'Cambia la transparencia del objeto (0 a 1).' },
  { kind: 'action', name: 'SetZIndex', labelEs: 'Fijar Capa (Z-Index)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['zIndex'], defaultParams: { zIndex: 10 }, aliases: ['CapaZ'], description: 'Cambia el orden de profundidad Z.' },
  { kind: 'action', name: 'SetFlipX', labelEs: 'Voltear Horizontal', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['flip'], defaultParams: { flip: true }, aliases: ['VoltearX'], description: 'Voltea el sprite horizontalmente.' },
  { kind: 'action', name: 'SetFlipY', labelEs: 'Voltear Vertical', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['flip'], defaultParams: { flip: true }, aliases: ['VoltearY'], description: 'Voltea el sprite verticalmente.' },
  { kind: 'action', name: 'SlideTo', labelEs: 'Deslizar A (X, Y, Seg)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['x', 'y', 'duration'], defaultParams: { x: 300, y: 300, duration: 1 }, aliases: ['DeslizarA'], description: 'Desliza el objeto hacia (X, Y).' },
  { kind: 'action', name: 'SetDraggable', labelEs: 'Configurar Arrastre', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['enabled', 'lockX', 'lockY', 'minX', 'maxX', 'minY', 'maxY'], defaultParams: { enabled: true }, aliases: ['Arrastrable'], description: 'Activa o configura el arrastre con ratón/táctil.' },
  { kind: 'action', name: 'EnableCollision', labelEs: 'Activar Colisión', category: 'Objeto', defaultObject: 'Actor', paramKeys: [], aliases: ['ActivarColision'], description: 'Habilita la detección de colisiones del objeto.' },
  { kind: 'action', name: 'DisableCollision', labelEs: 'Desactivar Colisión', category: 'Objeto', defaultObject: 'Actor', paramKeys: [], aliases: ['DesactivarColision'], description: 'Deshabilita la detección de colisiones del objeto.' },
  { kind: 'action', name: 'FollowObject', labelEs: 'Seguir Objeto', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['targetObjectName', 'speed'], defaultParams: { speed: 120 }, aliases: ['Seguir'], description: 'Persigue a otro objeto en 2D.' },
  { kind: 'action', name: 'MoveInDirection', labelEs: 'Mover Con Física en Dirección', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['direction', 'speed'], defaultParams: { direction: 'right', speed: 200 }, aliases: ['ImpulsarDireccion'], description: 'Aplica velocidad en una dirección.' },
  { kind: 'action', name: 'GenerateObjectAt', labelEs: 'Generar Objeto en Otro', category: 'Objeto', defaultObject: 'System', paramKeys: ['templateObjectName', 'targetObjectName'], aliases: ['GenerarEn'], description: 'Crea una plantilla en la posición de un objeto objetivo.' },
  { kind: 'action', name: 'ForceJump', labelEs: 'Forzar Salto', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['jumpForce'], defaultParams: { jumpForce: 400 }, aliases: ['Saltar'], description: 'Hace saltar al objeto.' },
  { kind: 'action', name: 'TriggerAttack', labelEs: 'Activar Ataque', category: 'Objeto', defaultObject: 'Actor', paramKeys: [], aliases: ['Atacar'], description: 'Ejecuta la animación/estado de ataque.' },
  { kind: 'action', name: 'Shoot', labelEs: 'Disparar Proyectil', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['damage', 'speed'], defaultParams: { damage: 10, speed: 500 }, aliases: ['Disparar'], description: 'Dispara un proyectil 2D.' },
  { kind: 'action', name: 'CreatePlayers', labelEs: 'Crear Clones Multijugador', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['count'], defaultParams: { count: 2 }, aliases: ['CrearJugadores'], description: 'Crea clones locales multijugador.' },
  { kind: 'action', name: 'DisconnectPlayers', labelEs: 'Desconectar Clones', category: 'Objeto', defaultObject: 'System', paramKeys: [], aliases: ['DesconectarJugadores'], description: 'Elimina clones multijugador.' },
  { kind: 'action', name: 'SetParent', labelEs: 'Establecer Padre', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['parentName'], aliases: ['UnirA'], description: 'Vincula este objeto a un objeto padre.' },
  { kind: 'action', name: 'Knockback', labelEs: 'Empujón (Knockback)', category: 'Objeto', defaultObject: 'Actor', paramKeys: ['force', 'fromObjectName'], defaultParams: { force: 300 }, aliases: ['Empujon'], description: 'Empuja el objeto lejos de otro.' },

  // Visuals & Animations
  { kind: 'action', name: 'PlayAnimation', labelEs: 'Reproducir Animación', category: 'Animación', defaultObject: 'Actor', paramKeys: ['animationId'], aliases: ['Animacion', 'ReproducirAnimacion', 'Animar'], description: 'Reproduce una animación del proyecto (por nombre o ID).' },
  { kind: 'action', name: 'SetSkin', labelEs: 'Establecer Skin', category: 'Visuales', defaultObject: 'Actor', paramKeys: ['imageUrl', 'color'], aliases: ['CambiarSkin'], description: 'Cambia la imagen o color del objeto.' },
  { kind: 'action', name: 'SetPlayerSkin', labelEs: 'Cambiar Skin de Jugador', category: 'Visuales', defaultObject: 'System', paramKeys: ['imageUrl', 'color'], aliases: ['SkinJugador'], description: 'Cambia la skin del jugador.' },
  { kind: 'action', name: 'PlayVideo', labelEs: 'Reproducir Vídeo', category: 'Visuales', defaultObject: 'Actor', paramKeys: ['videoAssetId'], aliases: ['ReproducirVideo'], description: 'Reproduce un vídeo del proyecto.' },
  { kind: 'action', name: 'PauseVideo', labelEs: 'Pausar Vídeo', category: 'Visuales', defaultObject: 'Actor', paramKeys: ['videoAssetId'], aliases: ['PausarVideo'], description: 'Pausa un vídeo del proyecto.' },
  { kind: 'action', name: 'StopVideo', labelEs: 'Detener Vídeo', category: 'Visuales', defaultObject: 'Actor', paramKeys: [], aliases: ['DetenerVideo'], description: 'Detiene la reproducción de vídeo.' },

  // Variables & Stats
  { kind: 'action', name: 'AddToVariable', labelEs: 'Sumar a Variable Global', category: 'Variables', defaultObject: 'System', paramKeys: ['variable', 'value'], defaultParams: { variable: 'score', value: 10 }, aliases: ['SumarVariable', 'Sumar'], description: 'Suma un valor a una variable global.' },
  { kind: 'action', name: 'SetVariable', labelEs: 'Fijar Variable Global', category: 'Variables', defaultObject: 'System', paramKeys: ['variable', 'value'], defaultParams: { variable: 'score', value: 0 }, aliases: ['FijarVariable', 'Variable'], description: 'Asigna un valor a una variable global.' },
  { kind: 'action', name: 'SetBooleanVariable', labelEs: 'Fijar Booleana Global', category: 'Variables', defaultObject: 'System', paramKeys: ['variable', 'valueBoolean'], defaultParams: { variable: 'flag', valueBoolean: true }, aliases: ['FijarBooleana'], description: 'Establece true/false en una variable global.' },
  { kind: 'action', name: 'ToggleBooleanVariable', labelEs: 'Alternar Booleana Global', category: 'Variables', defaultObject: 'System', paramKeys: ['variable'], defaultParams: { variable: 'flag' }, aliases: ['AlternarBooleana'], description: 'Invierte una variable booleana global.' },
  { kind: 'action', name: 'AddToObjectVariable', labelEs: 'Sumar a Variable de Objeto', category: 'Variables', defaultObject: 'Actor', paramKeys: ['variable', 'value'], defaultParams: { variable: 'puntos', value: 1 }, aliases: ['SumarVariableObjeto'], description: 'Suma a una variable local del objeto.' },
  { kind: 'action', name: 'SetObjectVariable', labelEs: 'Fijar Variable de Objeto', category: 'Variables', defaultObject: 'Actor', paramKeys: ['variable', 'value'], defaultParams: { variable: 'estado', value: 1 }, aliases: ['FijarVariableObjeto'], description: 'Establece una variable local del objeto.' },
  { kind: 'action', name: 'SetObjectBooleanVariable', labelEs: 'Fijar Booleana de Objeto', category: 'Variables', defaultObject: 'Actor', paramKeys: ['variable', 'valueBoolean'], defaultParams: { variable: 'activo', valueBoolean: true }, aliases: ['FijarBooleanaObjeto'], description: 'Establece true/false en una variable local.' },
  { kind: 'action', name: 'ToggleObjectBooleanVariable', labelEs: 'Alternar Booleana de Objeto', category: 'Variables', defaultObject: 'Actor', paramKeys: ['variable'], defaultParams: { variable: 'activo' }, aliases: ['AlternarBooleanaObjeto'], description: 'Invierte una variable booleana local.' },
  { kind: 'action', name: 'ModifyStat', labelEs: 'Modificar Estadística RPG', category: 'Variables', defaultObject: 'Actor', paramKeys: ['stat', 'operation', 'value'], defaultParams: { stat: 'hp', operation: 'subtract', value: 10 }, aliases: ['ModificarStat'], description: 'Modifica hp, maxHp o attack (add, subtract, set).' },
  { kind: 'action', name: 'GainHealth', labelEs: 'Ganar Salud', category: 'Variables', defaultObject: 'Actor', paramKeys: ['value'], defaultParams: { value: 10 }, aliases: ['Curar', 'GanarVida'], description: 'Suma puntos de salud al objeto.' },
  { kind: 'action', name: 'LoseHealth', labelEs: 'Perder Salud', category: 'Variables', defaultObject: 'Actor', paramKeys: ['value'], defaultParams: { value: 10 }, aliases: ['Danar', 'PerderVida'], description: 'Resta puntos de salud al objeto.' },
  { kind: 'action', name: 'SaveGame', labelEs: 'Guardar Partida', category: 'Variables', defaultObject: 'System', paramKeys: ['slot'], defaultParams: { slot: '1' }, aliases: ['GuardarPartida'], description: 'Guarda el progreso en una ranura.' },
  { kind: 'action', name: 'LoadGame', labelEs: 'Cargar Partida', category: 'Variables', defaultObject: 'System', paramKeys: ['slot'], defaultParams: { slot: '1' }, aliases: ['CargarPartida'], description: 'Carga una partida guardada.' },

  // Scene & Camera
  { kind: 'action', name: 'GoToScene', labelEs: 'Ir a Escena', category: 'Escena y Cámara', defaultObject: 'System', paramKeys: ['sceneName'], aliases: ['IrAEscena', 'CambiarEscena'], description: 'Cambia a otra escena del proyecto.' },
  { kind: 'action', name: 'SetBackgroundColor', labelEs: 'Color de Fondo', category: 'Escena y Cámara', defaultObject: 'System', paramKeys: ['color'], defaultParams: { color: '#1e1b4b' }, aliases: ['ColorFondo'], description: 'Cambia el color de fondo de la escena.' },
  { kind: 'action', name: 'SetCameraZoom', labelEs: 'Zoom de Cámara', category: 'Escena y Cámara', defaultObject: 'System', paramKeys: ['zoomLevel'], defaultParams: { zoomLevel: 1.2 }, aliases: ['ZoomCamara'], description: 'Cambia el nivel de zoom 2D.' },
  { kind: 'action', name: 'SetSceneUnlocked', labelEs: 'Desbloquear Escena', category: 'Escena y Cámara', defaultObject: 'System', paramKeys: ['sceneName', 'valueBoolean'], defaultParams: { valueBoolean: true }, aliases: ['DesbloquearEscena'], description: 'Marca una escena como desbloqueada/bloqueada.' },

  // UI
  { kind: 'action', name: 'SetUIText', labelEs: 'Establecer Texto UI', category: 'UI', defaultObject: 'Actor', paramKeys: ['text'], defaultParams: { text: 'Nuevo texto' }, aliases: ['TextoUI'], description: 'Actualiza el texto de un objeto UI.' },
  { kind: 'action', name: 'SetUILayer', labelEs: 'Cambiar / Mostrar / Esconder Capa UI', category: 'UI', defaultObject: 'System', paramKeys: ['uiLayerName', 'layerMode'], defaultParams: { uiLayerName: 'HUD', layerMode: 'switch' }, aliases: ['CambiarCapaUI', 'CapaUI', 'MostrarCapaUI', 'EsconderCapaUI', 'AlternarCapaUI'], description: 'Cambia a una capa de UI (switch) o la muestra/oculta (show, hide, toggle). Las capas ocultas no se pueden tocar.' },
  { kind: 'action', name: 'SetJoystickEnabled', labelEs: 'Activar/Desactivar Joystick', category: 'UI', defaultObject: 'System', paramKeys: ['enabled'], defaultParams: { enabled: true }, aliases: ['Joystick'], description: 'Muestra u oculta el joystick táctil.' },
  { kind: 'action', name: 'ShowDialogue', labelEs: 'Mostrar Diálogo', category: 'UI', defaultObject: 'System', paramKeys: ['dialogueText'], defaultParams: { dialogueText: '¡Hola aventurero!' }, aliases: ['Dialogo', 'MostrarDialogo'], description: 'Muestra una caja de diálogo en pantalla.' },
  { kind: 'action', name: 'ShowConsole', labelEs: 'Mostrar Consola', category: 'UI', defaultObject: 'System', paramKeys: [], aliases: ['Consola'], description: 'Abre la consola de comandos en juego.' },

  // Audio / Music
  { kind: 'action', name: 'PlaySound', labelEs: 'Reproducir Sonido', category: 'Audio', defaultObject: 'System', paramKeys: ['soundId', 'loop'], defaultParams: { loop: false }, aliases: ['Sonido', 'ReproducirSonido'], description: 'Reproduce un efecto de sonido del proyecto (por nombre o ID).' },
  { kind: 'action', name: 'SetBackgroundMusic', labelEs: 'Establecer Música de Fondo', category: 'Audio', defaultObject: 'System', paramKeys: ['soundId', 'loop'], defaultParams: { loop: true }, aliases: ['Musica', 'MusicaFondo', 'ReproducirMusica'], description: 'Reproduce música de fondo del proyecto (por nombre o ID).' },
  { kind: 'action', name: 'PauseBackgroundMusic', labelEs: 'Pausar Música', category: 'Audio', defaultObject: 'System', paramKeys: [], aliases: ['PausarMusica'], description: 'Pausa la música de fondo actual.' },
  { kind: 'action', name: 'ResumeBackgroundMusic', labelEs: 'Reanudar Música', category: 'Audio', defaultObject: 'System', paramKeys: [], aliases: ['ReanudarMusica'], description: 'Reanuda la música de fondo pausada.' },
  { kind: 'action', name: 'StopBackgroundMusic', labelEs: 'Detener Música', category: 'Audio', defaultObject: 'System', paramKeys: [], aliases: ['DetenerMusica'], description: 'Detiene la música de fondo.' },
  { kind: 'action', name: 'SetBackgroundMusicVolume', labelEs: 'Volumen de Música (0-100)', category: 'Audio', defaultObject: 'System', paramKeys: ['volume'], defaultParams: { volume: 80 }, aliases: ['VolumenMusica'], description: 'Ajusta el volumen de la música de fondo.' },

  // Time
  { kind: 'action', name: 'StartTimer', labelEs: 'Iniciar Temporizador', category: 'Tiempo', defaultObject: 'System', paramKeys: ['timerName', 'duration'], defaultParams: { timerName: 'miTimer', duration: 3 }, aliases: ['IniciarTimer'], description: 'Inicia un temporizador de N segundos.' },
  { kind: 'action', name: 'StopTimer', labelEs: 'Detener Temporizador', category: 'Tiempo', defaultObject: 'System', paramKeys: ['timerName'], defaultParams: { timerName: 'miTimer' }, aliases: ['DetenerTimer'], description: 'Detiene un temporizador activo.' },
  { kind: 'action', name: 'Wait', labelEs: 'Esperar X Segundos', category: 'Tiempo', defaultObject: 'System', paramKeys: ['duration'], defaultParams: { duration: 1 }, aliases: ['Esperar'], description: 'Pausa la cadena de acciones N segundos.' },

  // RPG & Multiplayer / Network
  { kind: 'action', name: 'SetQuestState', labelEs: 'Estado de Misión RPG', category: 'RPG', defaultObject: 'System', paramKeys: ['questId', 'questState'], defaultParams: { questId: 'mision_1', questState: 'completed' }, aliases: ['EstadoMision'], description: 'Actualiza el estado de una misión RPG.' },
  { kind: 'action', name: 'SetPlayerControls', labelEs: 'Configurar Controles Jugador (1–8)', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot', 'controlPreset', 'leftKey', 'rightKey', 'upKey', 'downKey', 'jumpKey', 'attackKey', 'runKey'], defaultParams: { playerSlot: 1, controlPreset: 'wasd', leftKey: 'a', rightKey: 'd', upKey: 'w', downKey: 's', jumpKey: 'space', attackKey: 'f', runKey: 'shift' }, aliases: ['ConfigurarControles', 'ControlesJugador'], description: 'Configura las teclas o preset de controles de Player 1..8.' },
  { kind: 'action', name: 'ShowPlayerSelectScreen', labelEs: 'Mostrar Selector de Personaje', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot', 'prompt'], defaultParams: { playerSlot: 1, prompt: 'Elige tu personaje' }, aliases: ['SelectorJugador', 'ElegirPersonaje'], description: 'Muestra la pantallita para elegir tipo de player disponible para el slot.' },
  { kind: 'action', name: 'JoinPlayerSlot', labelEs: 'Entrar Jugador en Ventana', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot', 'templateObjectName'], defaultParams: { playerSlot: 1, templateObjectName: '' }, aliases: ['EntrarJugador', 'UnirJugador'], description: 'Hace entrar a Player 1..8 (opcionalmente eligiendo plantilla de personaje).' },
  { kind: 'action', name: 'LeavePlayerSlot', labelEs: 'Salir Jugador de Ventana', category: 'Multijugador', defaultObject: 'System', paramKeys: ['playerSlot'], defaultParams: { playerSlot: 1 }, aliases: ['SalirJugador', 'DesconectarSlot'], description: 'Retira a Player 1..8 de su ventana activa.' },
  { kind: 'action', name: 'SetPlayerWindowsMode', labelEs: 'Modo Ventanas de Players', category: 'Multijugador', defaultObject: 'System', paramKeys: ['enabled', 'maxPlayers'], defaultParams: { enabled: true, maxPlayers: 4 }, aliases: ['VentanasPlayers', 'ModoVentanasPlayers'], description: 'Activa o desactiva las ventanas por jugador activo (1–8).' },
  { kind: 'action', name: 'CreateMatch', labelEs: 'Crear Partida Online', category: 'Red', defaultObject: 'System', paramKeys: ['maxPlayers'], defaultParams: { maxPlayers: 4 }, aliases: ['CrearPartida'], description: 'Crea una sala multijugador.' },
  { kind: 'action', name: 'JoinMatch', labelEs: 'Unirse a Partida Online', category: 'Red', defaultObject: 'System', paramKeys: ['matchId'], defaultParams: { matchId: 'sala_1' }, aliases: ['UnirsePartida'], description: 'Se une a una sala multijugador.' },
  { kind: 'action', name: 'SendNetworkMessage', labelEs: 'Enviar Mensaje de Red', category: 'Red', defaultObject: 'System', paramKeys: ['message'], defaultParams: { message: 'hola' }, aliases: ['EnviarMensajeRed'], description: 'Envía un mensaje a los jugadores.' },
  { kind: 'action', name: 'SetPlayerName', labelEs: 'Fijar Nombre Jugador', category: 'Red', defaultObject: 'Actor', paramKeys: ['name'], defaultParams: { name: 'Jugador' }, aliases: ['NombreJugador'], description: 'Cambia el nombre del jugador.' },
  { kind: 'action', name: 'SetTeam', labelEs: 'Asignar Equipo', category: 'Equipos', defaultObject: 'Actor', paramKeys: ['teamName'], defaultParams: { teamName: 'Jugador' }, aliases: ['AsignarEquipo', 'CambiarEquipo'], description: 'Asigna un equipo o facción al objeto.' },
  { kind: 'action', name: 'SetInvincible', labelEs: 'Hacer Invencible', category: 'Equipos', defaultObject: 'Actor', paramKeys: ['enabled', 'duration'], defaultParams: { enabled: true, duration: 0 }, aliases: ['Invencible', 'HacerInvencible'], description: 'Activa o desactiva la invencibilidad (opcionalmente N segundos).' },
];

const TRIGGER_BY_KEY = new Map<string, RetScriptSpec>();
RETSCRIPT_TRIGGER_SPECS.forEach((spec) => {
  TRIGGER_BY_KEY.set(spec.name.toLowerCase(), spec);
  spec.aliases?.forEach((a) => TRIGGER_BY_KEY.set(a.toLowerCase(), spec));
});

const ACTION_BY_KEY = new Map<string, RetScriptSpec>();
RETSCRIPT_ACTION_SPECS.forEach((spec) => {
  ACTION_BY_KEY.set(spec.name.toLowerCase(), spec);
  spec.aliases?.forEach((a) => ACTION_BY_KEY.set(a.toLowerCase(), spec));
});

export function findTriggerSpec(name: string): RetScriptSpec | undefined {
  return TRIGGER_BY_KEY.get(name.trim().toLowerCase());
}

export function findActionSpec(name: string): RetScriptSpec | undefined {
  return ACTION_BY_KEY.get(name.trim().toLowerCase());
}

function getDefaultActorName(ctx: RetScriptContext): string {
  const objs = ctx.scene?.gameObjects || [];
  const allNames = [
    ...objs.map((o) => o.name),
    ...(ctx.globalObjectsNames || []),
  ];
  const playerName = allNames.find(
    (name) => name.toLowerCase().includes('player') || name.toLowerCase().includes('jugador')
  );
  return playerName || objs[0]?.name || ctx.globalObjectsNames?.[0] || 'Player';
}

function getSecondObjectName(ctx: RetScriptContext, exclude?: string): string {
  const objs = ctx.scene?.gameObjects || [];
  const other = objs.find((o) => o.name !== exclude);
  if (other?.name) return other.name;
  const otherGlobal = (ctx.globalObjectsNames || []).find((n) => n !== exclude);
  return otherGlobal || ctx.globalObjectsNames?.[0] || 'Coin';
}

export const RETSCRIPT_FUNCTION_TEMPLATES: RetScriptFunctionTemplate[] = [
  {
    id: 'jump_space',
    title: 'Salto con Espacio',
    description: 'Al pulsar espacio, el jugador salta y reproduce sonido/animación si existen.',
    category: '2D',
    buildCode: (ctx, customName) => {
      const actor = getDefaultActorName(ctx);
      const jumpAnim = ctx.animations.find((a) => /jump|salto/i.test(a.name)) || ctx.animations[0];
      const jumpSfx = ctx.assets.find((a) => a.type === 'audio' && /jump|salto/i.test(a.name));
      const extraActions: string[] = [];
      if (jumpAnim) extraActions.push(`${actor}.PlayAnimation("${jumpAnim.name}")`);
      if (jumpSfx) extraActions.push(`System.PlaySound("${jumpSfx.name}", false)`);
      const actionsStr = [`${actor}.ForceJump(420)`, ...extraActions].join(', ');
      return `RetFunction ${customName || 'SaltarConEspacio'} {\n  Si System.OnKeyPress("space") = ${actionsStr}.\n}`;
    },
  },
  {
    id: 'collect_item',
    title: 'Recoger Objeto (+Puntos)',
    description: 'Al chocar con un objeto, suma puntos a una variable y destruye el objeto.',
    category: '2D',
    buildCode: (ctx, customName) => {
      const actor = getDefaultActorName(ctx);
      const target = getSecondObjectName(ctx, actor);
      const varName = ctx.globalVariables[0]?.name || 'score';
      const sfx = ctx.assets.find((a) => a.type === 'audio');
      const sfxPart = sfx ? `, System.PlaySound("${sfx.name}", false)` : '';
      return `RetFunction ${customName || 'RecogerObjeto'} {\n  Si ${actor}.OnCollisionWith("${target}") = System.AddToVariable("${varName}", 10)${sfxPart}, ${target}.Destroy().\n}`;
    },
  },
  {
    id: 'play_anim_move',
    title: 'Animación al Moverse / Quieto',
    description: 'Cambia entre animación de correr y reposo usando animaciones del proyecto.',
    category: 'Animación',
    buildCode: (ctx, customName) => {
      const actor = getDefaultActorName(ctx);
      const is3D = ctx.scene?.sceneMode === '3d';
      if (is3D) {
        const poseWalk = ctx.poseAnimations[0]?.name || 'Caminar';
        const poseIdle = ctx.poseAnimations[1]?.name || 'Reposo';
        return `RetFunction ${customName || 'AnimacionMovimiento3D'} {\n  Si ${actor}.IsMoving() = ${actor}.PlayAnimation3D("${poseWalk}", "", "true", 1).\n  Si ${actor}.IsIdle() = ${actor}.PlayAnimation3D("${poseIdle}", "", "true", 1).\n}`;
      }
      const walkAnim = ctx.animations[0]?.name || 'Correr';
      const idleAnim = ctx.animations[1]?.name || 'Idle';
      return `RetFunction ${customName || 'AnimacionMovimiento'} {\n  Si ${actor}.IsMoving() = ${actor}.PlayAnimation("${walkAnim}").\n  Si ${actor}.IsIdle() = ${actor}.PlayAnimation("${idleAnim}").\n}`;
    },
  },
  {
    id: 'bg_music_start',
    title: 'Música de Fondo al Iniciar',
    description: 'Inicia la música del proyecto automáticamente al empezar la escena.',
    category: 'Audio',
    buildCode: (ctx, customName) => {
      const audio = ctx.assets.find((a) => a.type === 'audio');
      const audioName = audio?.name || 'MusicaFondo';
      return `RetFunction ${customName || 'IniciarMusica'} {\n  Si System.OnStart() = System.SetBackgroundMusic("${audioName}", true), System.SetBackgroundMusicVolume(80).\n}`;
    },
  },
  {
    id: 'scene_by_score',
    title: 'Cambiar Escena por Puntos',
    description: 'Cambia de escena cuando una variable global alcanza un valor.',
    category: 'Sistema',
    buildCode: (ctx, customName) => {
      const varName = ctx.globalVariables[0]?.name || 'score';
      const otherScene = ctx.allScenes.find((s) => s.id !== ctx.scene?.id)?.name || ctx.allScenes[0]?.name || 'Escena 2';
      return `RetFunction ${customName || 'VictoriaPorPuntos'} {\n  Si System.CompareVariable("${varName}", ">=", 30) = System.GoToScene("${otherScene}").\n}`;
    },
  },
  {
    id: 'shoot_3d',
    title: 'Disparo y Cámara 3D',
    description: 'Configura cámara en 3ª persona y disparo 3D al pulsar Espacio.',
    category: '3D',
    buildCode: (ctx, customName) => {
      const actor = getDefaultActorName(ctx);
      return `RetFunction ${customName || 'Combate3D'} {\n  Si System.OnStart() = System.SetCamera3DMode("thirdPerson", "${actor}").\n  Si System.OnKeyPress("space") = ${actor}.Shoot3D(20, 15, "#facc15").\n}`;
    },
  },
  {
    id: 'multiplayer_select_controls',
    title: 'Multiplayer: Selector y Controles (P1 / P2)',
    description: 'Al entrar Player 1 muestra el selector de personaje y configura controles P1/P2.',
    category: 'Sistema',
    buildCode: (_ctx, customName) => {
      return `RetFunction ${customName || 'MultiplayerInicio'} {\n  Si System.OnStart() = System.SetPlayerWindowsMode(true, 4), System.SetPlayerControls(1, "wasd", "a", "d", "w", "s", "space", "f", "shift"), System.SetPlayerControls(2, "arrows", "arrowleft", "arrowright", "arrowup", "arrowdown", "enter", "control", "shift").\n  Si System.OnPlayerJoined(1) = System.ShowPlayerSelectScreen(1, "Elige tu personaje").\n}`;
    },
  },
  {
    id: 'empty_func',
    title: 'RetFunction Vacía',
    description: 'Crea una estructura RetFunction limpia lista para rellenar.',
    category: 'Sistema',
    buildCode: (ctx, customName) => {
      const actor = getDefaultActorName(ctx);
      return `RetFunction ${customName || 'MiFuncion'} {\n  Si System.OnStart() = ${actor}.SetVisible(true).\n}`;
    },
  },
];

// --- Helper functions for resolving project assets/animations/values ---

function normalizeBooleanInput(val: any): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  if (['false', 'no', 'inactivo', 'oculto', 'apagado', 'off', '0', 'falso'].includes(s)) return false;
  return true;
}

function normalizeDirectionInput(val: any): string {
  const s = String(val ?? '').trim().toLowerCase();
  if (['derecha', 'right', 'der'].includes(s)) return 'right';
  if (['izquierda', 'left', 'izq'].includes(s)) return 'left';
  if (['arriba', 'up'].includes(s)) return 'up';
  if (['abajo', 'down'].includes(s)) return 'down';
  return String(val ?? 'right');
}

function resolveSoundId(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const match = ctx.assets.find(
    (a) =>
      a.type === 'audio' &&
      (a.id === s || a.name.toLowerCase() === s.toLowerCase() || a.url === s)
  );
  return match ? match.id : s;
}

function resolveAnimationId(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const anim2D = ctx.animations.find(
    (a) => a.id === s || a.name.toLowerCase() === s.toLowerCase()
  );
  if (anim2D) return anim2D.id;
  const objAnims = (ctx.scene?.gameObjects || []).flatMap((o) => o.animations || []);
  const objMatch = objAnims.find((a) => a.id === s || a.name.toLowerCase() === s.toLowerCase());
  if (objMatch) return objMatch.id;
  const pose = ctx.poseAnimations.find(
    (pa) => pa.id === s || pa.name.toLowerCase() === s.toLowerCase()
  );
  if (pose) return pose.id;
  return s;
}

function resolvePoseAnimationId(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const pose = ctx.poseAnimations.find(
    (pa) => pa.id === s || pa.name.toLowerCase() === s.toLowerCase()
  );
  return pose ? pose.id : s;
}

function resolveVideoId(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const vid = ctx.assets.find(
    (a) => a.type === 'video' && (a.id === s || a.name.toLowerCase() === s.toLowerCase())
  );
  return vid ? vid.id : s;
}

function resolveImageUrl(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const img = ctx.assets.find(
    (a) => a.type === 'image' && (a.url === s || a.id === s || a.name.toLowerCase() === s.toLowerCase())
  );
  return img ? img.url : s;
}

function resolveModelUrl(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const mdl = ctx.assets.find(
    (a) =>
      (a.type === '3d-model' || String(a.type) === 'model') &&
      (a.url === s || a.id === s || a.name.toLowerCase() === s.toLowerCase())
  );
  return mdl ? mdl.url : s;
}

function resolveSceneName(raw: any, ctx: RetScriptContext): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const sc = ctx.allScenes.find(
    (item) => item.name.toLowerCase() === s.toLowerCase() || item.id === s
  );
  return sc ? sc.name : s;
}

function formatSoundName(idOrUrl: any, ctx: RetScriptContext): string {
  const s = String(idOrUrl ?? '').trim();
  if (!s) return '';
  const match = ctx.assets.find((a) => a.type === 'audio' && (a.id === s || a.url === s));
  return match ? match.name : s;
}

function formatAnimationName(id: any, ctx: RetScriptContext): string {
  const s = String(id ?? '').trim();
  if (!s) return '';
  const a2d = ctx.animations.find((a) => a.id === s || a.name === s);
  if (a2d) return a2d.name;
  const objAnims = (ctx.scene?.gameObjects || []).flatMap((o) => o.animations || []);
  const oa = objAnims.find((a) => a.id === s || a.name === s);
  if (oa) return oa.name;
  const pa = ctx.poseAnimations.find((p) => p.id === s || p.name === s);
  if (pa) return pa.name;
  return s;
}

function formatVideoName(id: any, ctx: RetScriptContext): string {
  const s = String(id ?? '').trim();
  if (!s) return '';
  const vid = ctx.assets.find((a) => a.type === 'video' && a.id === s);
  return vid ? vid.name : s;
}

function formatImageName(url: any, ctx: RetScriptContext): string {
  const s = String(url ?? '').trim();
  if (!s) return '';
  const img = ctx.assets.find((a) => a.type === 'image' && (a.url === s || a.id === s));
  return img ? img.name : s;
}

function formatModelName(url: any, ctx: RetScriptContext): string {
  const s = String(url ?? '').trim();
  if (!s) return '';
  const mdl = ctx.assets.find(
    (a) => (a.type === '3d-model' || String(a.type) === 'model') && (a.url === s || a.id === s)
  );
  return mdl ? mdl.name : s;
}

function sanitizeIdentifier(raw: string, fallback = 'Funcion'): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `Fn_${cleaned}` : cleaned;
}

function formatLiteral(val: any): string {
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  const str = String(val ?? '');
  if (str === 'true' || str === 'false') return str;
  if (str !== '' && /^-?\d+(\.\d+)?$/.test(str)) return str;
  return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// --- Decompiler: Visual GameEvents -> RetScript ---

function formatConditionCall(cond: Condition, ctx: RetScriptContext): string {
  const obj = cond.object || 'System';
  const trig = cond.trigger;
  const spec = findTriggerSpec(trig);
  const p = cond.params || {};

  if (trig === 'OnCollisionWith') {
    return `${obj}.${trig}(${formatLiteral(cond.target || '')})`;
  }
  if (trig === 'OnVerticalCollision' || trig === 'OnHorizontalCollision') {
    const side = p.side ? String(p.side).toLowerCase() : 'any';
    if (side && side !== 'any') {
      return `${obj}.${trig}(${formatLiteral(cond.target || 'Any')}, ${formatLiteral(side)})`;
    }
    return `${obj}.${trig}(${formatLiteral(cond.target || '')})`;
  }
  if (trig === 'Distance3DLessThan') {
    const target = cond.target || p.targetObjectName || '';
    const dist = p.distance ?? 3;
    return `${obj}.Distance3DLessThan(${formatLiteral(target)}, ${formatLiteral(dist)})`;
  }
  if (!spec || spec.paramKeys.length === 0) {
    return `${obj}.${trig}()`;
  }
  const args = spec.paramKeys
    .map((k) => {
      let val = p[k];
      if (val === undefined && k === 'operator') val = '==';
      if (val === undefined && k === 'valueBoolean') val = true;
      if (val === undefined) val = '';
      return formatLiteral(val);
    });
  // Trim trailing empty optional args
  while (args.length > 0 && args[args.length - 1] === '""') {
    args.pop();
  }
  return `${obj}.${trig}(${args.join(', ')})`;
}

function formatActionCall(act: Action, ctx: RetScriptContext): string {
  const obj = act.object || 'System';
  const actName = act.action;
  const spec = findActionSpec(actName);
  const p = act.params || {};

  if (actName === 'CreateObject') {
    if (p.positionType === 'relativeToObject' && p.relativeToObjectName) {
      return `${obj}.CreateObject(templateObjectName: ${formatLiteral(p.templateObjectName || '')}, relativeToObjectName: ${formatLiteral(p.relativeToObjectName)}, offsetX: ${formatLiteral(Number(p.offsetX ?? 0))}, offsetY: ${formatLiteral(Number(p.offsetY ?? 0))})`;
    }
    return `${obj}.CreateObject(${formatLiteral(p.templateObjectName || '')}, ${formatLiteral(Number(p.x ?? 0))}, ${formatLiteral(Number(p.y ?? 0))})`;
  }

  if (actName === 'PlayAnimation') {
    return `${obj}.PlayAnimation(${formatLiteral(formatAnimationName(p.animationId, ctx))})`;
  }
  if (actName === 'PlayAnimation3D') {
    const poseLabel = p.poseAnimationId ? formatAnimationName(p.poseAnimationId, ctx) : '';
    const clipLabel = p.modelAnimName || '';
    const loop3D = p.loop3D ?? 'default';
    const speed = p.speed ?? 1;
    return `${obj}.PlayAnimation3D(${formatLiteral(poseLabel)}, ${formatLiteral(clipLabel)}, ${formatLiteral(loop3D)}, ${formatLiteral(speed)})`;
  }
  if (actName === 'PlaySound' || actName === 'SetBackgroundMusic') {
    const soundLabel = formatSoundName(p.soundId, ctx);
    const defaultLoop = actName === 'SetBackgroundMusic';
    const loopVal = p.loop !== undefined ? Boolean(p.loop) : defaultLoop;
    return `${obj}.${actName}(${formatLiteral(soundLabel)}, ${formatLiteral(loopVal)})`;
  }
  if (actName === 'PlayVideo' || actName === 'PauseVideo') {
    return `${obj}.${actName}(${formatLiteral(formatVideoName(p.videoAssetId, ctx))})`;
  }
  if (actName === 'SetSkin' || actName === 'SetPlayerSkin') {
    return `${obj}.${actName}(${formatLiteral(formatImageName(p.imageUrl, ctx))}, ${formatLiteral(p.color || '')})`;
  }
  if (actName === 'SetSkybox3D') {
    return `${obj}.SetSkybox3D(${formatLiteral(formatImageName(p.imageUrl, ctx))})`;
  }
  if (actName === 'SetModel3D') {
    return `${obj}.SetModel3D(${formatLiteral(formatModelName(p.modelUrl, ctx))})`;
  }

  if (!spec || spec.paramKeys.length === 0) {
    return `${obj}.${actName}()`;
  }

  const args = spec.paramKeys.map((k) => {
    let val = p[k];
    if (val === undefined) {
      if (spec.defaultParams && spec.defaultParams[k] !== undefined) {
        val = spec.defaultParams[k];
      } else {
        val = '';
      }
    }
    return formatLiteral(val);
  });

  while (args.length > 0 && args[args.length - 1] === '""') {
    args.pop();
  }
  return `${obj}.${actName}(${args.join(', ')})`;
}

export function eventsToRetScript(events: GameEvent[], ctx: RetScriptContext): string {
  if (!events || events.length === 0) {
    return '';
  }

  const blocks: string[] = [];
  events.forEach((ev, index) => {
    const firstTrigger = ev.conditions?.[0]?.trigger || 'Evento';
    const fnName = sanitizeIdentifier(
      ev.retScriptName || `${ev.dimension === '3D' || ev.programmingMode === 'blocks' ? 'Fn3D' : 'Fn'}_${index + 1}_${firstTrigger}`
    );
    const condParts = (ev.conditions || []).map((c) => formatConditionCall(c, ctx));
    const actParts = (ev.actions || []).map((a) => formatActionCall(a, ctx));
    const condStr = condParts.length > 0 ? condParts.join(' & ') : 'System.Always()';
    const actStr = actParts.length > 0 ? actParts.join(', ') : 'System.ShowConsole()';
    const dimPrefix = ev.dimension === '3D' || ev.programmingMode === 'blocks' ? '@3D ' : '';
    blocks.push(`${dimPrefix}RetFunction ${fnName} {\n  Si ${condStr} = ${actStr}.\n}`);
  });

  return blocks.join('\n\n');
}

// --- Lexer & Parser for RetScript ---

type TokenType =
  | 'IDENT'
  | 'STRING'
  | 'NUMBER'
  | 'BOOLEAN'
  | 'LBRACE'
  | 'RBRACE'
  | 'LPAREN'
  | 'RPAREN'
  | 'DOT'
  | 'COLON'
  | 'COMMA'
  | 'SEMICOLON'
  | 'EQUALS'
  | 'AMP'
  | 'PLUS'
  | 'AT'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

function tokenizeRetScript(source: string): { tokens: Token[]; errors: RetScriptDiagnostic[] } {
  const tokens: Token[] = [];
  const errors: RetScriptDiagnostic[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1) => {
    for (let k = 0; k < count; k++) {
      if (source[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < source.length) {
    const ch = source[i];

    // Whitespace
    if (/\s/.test(ch)) {
      advance();
      continue;
    }

    // Line comments // or #
    if ((ch === '/' && source[i + 1] === '/') || ch === '#') {
      while (i < source.length && source[i] !== '\n') advance();
      continue;
    }

    // Block comments /* ... */
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      const startCol = col;
      advance(2);
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        advance();
      }
      if (i >= source.length) {
        errors.push({ line: startLine, column: startCol, severity: 'error', message: 'Comentario de bloque /* sin cerrar.' });
        break;
      }
      advance(2);
      continue;
    }

    const startLine = line;
    const startCol = col;

    // String literals "..." or '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      advance();
      let str = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === '\\' && i + 1 < source.length) {
          const next = source[i + 1];
          if (next === 'n') str += '\n';
          else if (next === 't') str += '\t';
          else str += next;
          advance(2);
          continue;
        }
        if (c === quote) {
          closed = true;
          advance();
          break;
        }
        if (c === '\n') break;
        str += c;
        advance();
      }
      if (!closed) {
        errors.push({ line: startLine, column: startCol, severity: 'error', message: `Cadena sin cerrar (${quote}).` });
      }
      tokens.push({ type: 'STRING', value: str, line: startLine, column: startCol });
      continue;
    }

    // Number literals (supports negative numbers and decimals like -3.5)
    if (/\d/.test(ch) || (ch === '-' && /\d/.test(source[i + 1] || ''))) {
      let numStr = '';
      if (ch === '-') {
        numStr += '-';
        advance();
      }
      while (i < source.length && /\d/.test(source[i])) {
        numStr += source[i];
        advance();
      }
      if (source[i] === '.' && /\d/.test(source[i + 1] || '')) {
        numStr += '.';
        advance();
        while (i < source.length && /\d/.test(source[i])) {
          numStr += source[i];
          advance();
        }
      }
      tokens.push({ type: 'NUMBER', value: numStr, line: startLine, column: startCol });
      continue;
    }

    // Double-char &&
    if (ch === '&' && source[i + 1] === '&') {
      tokens.push({ type: 'AMP', value: '&&', line: startLine, column: startCol });
      advance(2);
      continue;
    }

    // Single-char punctuation
    const singleMap: Record<string, TokenType> = {
      '{': 'LBRACE',
      '}': 'RBRACE',
      '(': 'LPAREN',
      ')': 'RPAREN',
      '.': 'DOT',
      ':': 'COLON',
      ',': 'COMMA',
      ';': 'SEMICOLON',
      '=': 'EQUALS',
      '&': 'AMP',
      '+': 'PLUS',
      '@': 'AT',
    };
    if (singleMap[ch]) {
      tokens.push({ type: singleMap[ch], value: ch, line: startLine, column: startCol });
      advance();
      continue;
    }

    // Comparison operator tokens if written bare (e.g., >=, <=, !=, ==, >, <)
    if (ch === '=' && source[i + 1] === '=') {
      tokens.push({ type: 'STRING', value: '==', line: startLine, column: startCol });
      advance(2);
      continue;
    }
    if ((ch === '!' || ch === '>' || ch === '<') && source[i + 1] === '=') {
      tokens.push({ type: 'STRING', value: ch + '=', line: startLine, column: startCol });
      advance(2);
      continue;
    }
    if (ch === '>' || ch === '<') {
      tokens.push({ type: 'STRING', value: ch, line: startLine, column: startCol });
      advance();
      continue;
    }

    // Identifiers (including Unicode accents/letters and hyphens inside bare names if needed)
    if (/[a-zA-Z0-9_áéíóúÁÉÍÓÚñÑüÜ]/.test(ch)) {
      let ident = '';
      while (i < source.length && /[a-zA-Z0-9_áéíóúÁÉÍÓÚñÑüÜ-]/.test(source[i])) {
        ident += source[i];
        advance();
      }
      const lower = ident.toLowerCase();
      if (lower === 'true' || lower === 'false' || lower === 'verdadero' || lower === 'falso') {
        tokens.push({
          type: 'BOOLEAN',
          value: lower === 'true' || lower === 'verdadero' ? 'true' : 'false',
          line: startLine,
          column: startCol,
        });
      } else {
        tokens.push({ type: 'IDENT', value: ident, line: startLine, column: startCol });
      }
      continue;
    }

    errors.push({
      line: startLine,
      column: startCol,
      severity: 'error',
      message: `Carácter inesperado "${ch}".`,
    });
    advance();
  }

  tokens.push({ type: 'EOF', value: '', line, column: col });
  return { tokens, errors };
}

function buildConditionFromCall(
  objectName: string,
  methodName: string,
  posArgs: any[],
  namedArgs: Record<string, any>,
  spec: RetScriptSpec,
  ctx: RetScriptContext
): Condition {
  const params: Record<string, any> = { ...(spec.defaultParams || {}) };
  let target: string | undefined;

  spec.paramKeys.forEach((key, idx) => {
    const val = namedArgs[key] !== undefined ? namedArgs[key] : posArgs[idx];
    if (val !== undefined) {
      if (key === 'target') {
        target = String(val);
      } else {
        params[key] = val;
      }
    }
  });

  // Also check explicit named 'targetObjectName' or 'target'
  if (namedArgs.target !== undefined) target = String(namedArgs.target);
  if (namedArgs.targetObjectName !== undefined) target = String(namedArgs.targetObjectName);

  if (spec.name === 'CompareBooleanVariable' || spec.name === 'CompareObjectBooleanVariable') {
    const rawBool = namedArgs.valueBoolean ?? namedArgs.value ?? posArgs[1];
    if (rawBool !== undefined) {
      params.valueBoolean = normalizeBooleanInput(rawBool);
    }
  }
  if (spec.name === 'IsSceneUnlocked' && params.sceneName) {
    params.sceneName = resolveSceneName(params.sceneName, ctx);
  }
  if (spec.name === 'Distance3DLessThan') {
    if (params.distance !== undefined) params.distance = Number(params.distance);
    if (target) params.targetObjectName = target;
  }
  if (spec.name === 'EveryXSeconds' && params.interval !== undefined) {
    params.interval = Number(params.interval);
  }
  if (spec.name === 'CompareVariable' || spec.name === 'CompareObjectVariable' || spec.name === 'CompareStat') {
    if (params.value !== undefined) params.value = String(params.value);
    if (typeof params.variable === 'string') params.variable = params.variable.trim();
  }
  if (spec.name === 'OnKeyPress' || spec.name === 'OnKeyRelease') {
    if (params.key !== undefined) {
      const rawK = String(params.key).trim().toLowerCase();
      const keyAlias: Record<string, string> = {
        ' ': 'space',
        spacebar: 'space',
        espacio: 'space',
        up: 'arrowup',
        arriba: 'arrowup',
        down: 'arrowdown',
        abajo: 'arrowdown',
        left: 'arrowleft',
        izquierda: 'arrowleft',
        right: 'arrowright',
        derecha: 'arrowright',
        ctrl: 'control',
        esc: 'escape',
        intro: 'enter',
        return: 'enter',
      };
      params.key = keyAlias[rawK] || rawK;
    }
  }
  if (spec.name === 'OnVerticalCollision' || spec.name === 'OnHorizontalCollision') {
    if (params.side !== undefined) {
      const rawS = String(params.side).trim().toLowerCase();
      const sideAlias: Record<string, string> = {
        arriba: 'top',
        encima: 'top',
        top: 'top',
        abajo: 'bottom',
        debajo: 'bottom',
        bottom: 'bottom',
        izq: 'left',
        izquierda: 'left',
        left: 'left',
        der: 'right',
        derecha: 'right',
        right: 'right',
        cualquiera: 'any',
        ambos: 'any',
        any: 'any',
        '': 'any',
      };
      params.side = sideAlias[rawS] || rawS;
    } else {
      params.side = 'any';
    }
  }

  if (spec.name === 'OnPlayerJoined' || spec.name === 'IsPlayerJoined' || spec.name === 'OnPlayerLeft' || spec.name === 'OnPlayerControlAction') {
    if (params.playerSlot !== undefined) {
      params.playerSlot = Math.max(0, Math.min(8, Number(params.playerSlot) || 0));
    }
    if (spec.name === 'OnPlayerControlAction' && params.controlAction !== undefined) {
      params.controlAction = String(params.controlAction).trim().toLowerCase();
    }
  }

  if (spec.name === 'IsUILayerVisible') {
    params.uiLayerName = String(params.uiLayerName || '').trim();
  }

  return {
    object: objectName,
    trigger: spec.name as Condition['trigger'],
    ...(target ? { target } : {}),
    params,
  };
}

function buildActionFromCall(
  objectName: string,
  methodName: string,
  posArgs: any[],
  namedArgs: Record<string, any>,
  spec: RetScriptSpec,
  ctx: RetScriptContext
): Action {
  const params: Record<string, any> = { ...(spec.defaultParams || {}) };

  spec.paramKeys.forEach((key, idx) => {
    const val = namedArgs[key] !== undefined ? namedArgs[key] : posArgs[idx];
    if (val !== undefined) {
      params[key] = val;
    }
  });

  // Merge any extra named args directly
  Object.entries(namedArgs).forEach(([k, v]) => {
    if (v !== undefined) params[k] = v;
  });

  // Action-specific normalization & project resource resolution
  switch (spec.name) {
    case 'CreateObject':
      if (params.relativeToObjectName) {
        params.positionType = 'relativeToObject';
        params.offsetX = Number(params.offsetX ?? 0);
        params.offsetY = Number(params.offsetY ?? 0);
      } else {
        params.positionType = params.positionType || 'absolute';
        if (params.x !== undefined) params.x = Number(params.x);
        if (params.y !== undefined) params.y = Number(params.y);
      }
      break;
    case 'PlayAnimation':
      if (params.animationId !== undefined) {
        params.animationId = resolveAnimationId(params.animationId, ctx);
      } else if (posArgs[0] !== undefined) {
        params.animationId = resolveAnimationId(posArgs[0], ctx);
      }
      break;
    case 'PlayAnimation3D':
      if (params.poseAnimationId) {
        const resolved = resolvePoseAnimationId(params.poseAnimationId, ctx);
        const foundPose = ctx.poseAnimations.some((pa) => pa.id === resolved);
        if (foundPose) {
          params.poseAnimationId = resolved;
        } else if (!params.modelAnimName) {
          params.modelAnimName = String(params.poseAnimationId);
          params.poseAnimationId = '';
        }
      }
      if (params.loop3D !== undefined) params.loop3D = String(params.loop3D);
      if (params.speed !== undefined) params.speed = Number(params.speed);
      break;
    case 'PlaySound':
    case 'SetBackgroundMusic':
      if (params.soundId !== undefined) {
        params.soundId = resolveSoundId(params.soundId, ctx);
      }
      if (params.loop !== undefined) {
        params.loop = normalizeBooleanInput(params.loop);
      }
      break;
    case 'PlayVideo':
    case 'PauseVideo':
      if (params.videoAssetId !== undefined) {
        params.videoAssetId = resolveVideoId(params.videoAssetId, ctx);
      }
      break;
    case 'SetSkin':
    case 'SetPlayerSkin':
    case 'SetSkybox3D':
      if (params.imageUrl !== undefined) {
        params.imageUrl = resolveImageUrl(params.imageUrl, ctx);
      }
      break;
    case 'SetModel3D':
      if (params.modelUrl !== undefined) {
        params.modelUrl = resolveModelUrl(params.modelUrl, ctx);
      }
      break;
    case 'GoToScene':
      if (params.sceneName !== undefined) {
        params.sceneName = resolveSceneName(params.sceneName, ctx);
      }
      break;
    case 'SetSceneUnlocked':
      if (params.sceneName !== undefined) params.sceneName = resolveSceneName(params.sceneName, ctx);
      if (params.valueBoolean !== undefined) params.valueBoolean = normalizeBooleanInput(params.valueBoolean);
      break;
    case 'SetVisible':
      if (params.visible !== undefined) params.visible = normalizeBooleanInput(params.visible);
      break;
    case 'SetFlipX':
    case 'SetFlipY':
      if (params.flip !== undefined) params.flip = normalizeBooleanInput(params.flip);
      break;
    case 'SetCamera3DMovement':
    case 'SetFog3D':
    case 'SetJoystickEnabled':
    case 'SetDraggable':
      if (params.enabled !== undefined) params.enabled = normalizeBooleanInput(params.enabled);
      if (params.lockX !== undefined) params.lockX = normalizeBooleanInput(params.lockX);
      if (params.lockY !== undefined) params.lockY = normalizeBooleanInput(params.lockY);
      break;
    case 'SetBooleanVariable':
    case 'SetObjectBooleanVariable':
      if (params.valueBoolean !== undefined) {
        params.valueBoolean = normalizeBooleanInput(params.valueBoolean);
      } else if (namedArgs.value !== undefined) {
        params.valueBoolean = normalizeBooleanInput(namedArgs.value);
      }
      break;
    case 'MoveObject':
    case 'MoveInDirection':
      if (params.direction !== undefined) {
        params.direction = normalizeDirectionInput(params.direction);
      }
      if (params.speed !== undefined) params.speed = Number(params.speed);
      break;
    case 'SetPlayerControls':
      if (params.playerSlot !== undefined) params.playerSlot = Math.max(1, Math.min(8, Number(params.playerSlot) || 1));
      if (params.controlPreset !== undefined) params.controlPreset = String(params.controlPreset).trim().toLowerCase();
      ['leftKey', 'rightKey', 'upKey', 'downKey', 'jumpKey', 'attackKey', 'runKey'].forEach((k) => {
        if (params[k] !== undefined) params[k] = String(params[k]).trim().toLowerCase();
      });
      break;
    case 'ShowPlayerSelectScreen':
    case 'JoinPlayerSlot':
    case 'LeavePlayerSlot':
      if (params.playerSlot !== undefined) params.playerSlot = Math.max(1, Math.min(8, Number(params.playerSlot) || 1));
      break;
    case 'SetPlayerWindowsMode':
      if (params.enabled !== undefined) params.enabled = normalizeBooleanInput(params.enabled);
      if (params.maxPlayers !== undefined) params.maxPlayers = Math.max(1, Math.min(8, Number(params.maxPlayers) || 4));
      break;
    case 'SetInvincible':
      if (params.enabled !== undefined) params.enabled = normalizeBooleanInput(params.enabled);
      if (params.duration !== undefined) params.duration = Math.max(0, Number(params.duration) || 0);
      break;
    case 'SetTeam':
      if (params.teamName !== undefined) params.teamName = String(params.teamName).trim();
      break;
    case 'SetUILayer': {
      if (params.uiLayerName !== undefined) params.uiLayerName = String(params.uiLayerName).trim();
      const aliasLower = methodName.toLowerCase();
      if (!namedArgs.layerMode && posArgs[1] === undefined) {
        if (aliasLower.includes('mostrar')) params.layerMode = 'show';
        else if (aliasLower.includes('esconder') || aliasLower.includes('ocultar')) params.layerMode = 'hide';
        else if (aliasLower.includes('alternar')) params.layerMode = 'toggle';
      }
      if (params.layerMode !== undefined) {
        const m = String(params.layerMode).trim().toLowerCase();
        const modeMap: Record<string, string> = {
          cambiar: 'switch',
          switch: 'switch',
          mostrar: 'show',
          show: 'show',
          esconder: 'hide',
          ocultar: 'hide',
          hide: 'hide',
          alternar: 'toggle',
          toggle: 'toggle',
        };
        params.layerMode = modeMap[m] || m || 'switch';
      }
      break;
    }
    default:
      break;
  }

  return {
    object: objectName,
    action: spec.name as Action['action'],
    params,
  };
}

function findClosestName(input: string, candidates: string[]): string | null {
  const target = input.toLowerCase();
  let best: string | null = null;
  let bestScore = Infinity;
  for (const cand of candidates) {
    const c = cand.toLowerCase();
    if (c.includes(target) || target.includes(c)) {
      return cand;
    }
    // Simple Levenshtein
    const dp = Array.from({ length: target.length + 1 }, (_, i) => [i]);
    for (let j = 0; j <= c.length; j++) dp[0][j] = j;
    for (let i = 1; i <= target.length; i++) {
      for (let j = 1; j <= c.length; j++) {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (target[i - 1] === c[j - 1] ? 0 : 1)
        );
      }
    }
    const dist = dp[target.length][c.length];
    if (dist < bestScore && dist <= 4) {
      bestScore = dist;
      best = cand;
    }
  }
  return best;
}

export function parseRetScript(
  source: string,
  ctx: RetScriptContext,
  existingEvents: GameEvent[] = []
): RetScriptParseResult {
  const { tokens, errors: lexErrors } = tokenizeRetScript(source);
  const errors: RetScriptDiagnostic[] = [...lexErrors];
  const warnings: RetScriptDiagnostic[] = [];
  const events: GameEvent[] = [];
  const functions: RetScriptParseResult['functions'] = [];

  let pos = 0;
  const peek = (offset = 0) => tokens[Math.min(pos + offset, tokens.length - 1)];
  const next = () => tokens[pos++];

  const isCallStarter = (tok: Token) => tok.type === 'IDENT';

  const parseValue = (): any => {
    const tok = peek();
    if (tok.type === 'STRING') {
      next();
      return tok.value;
    }
    if (tok.type === 'NUMBER') {
      next();
      return Number(tok.value);
    }
    if (tok.type === 'BOOLEAN') {
      next();
      return tok.value === 'true';
    }
    if (tok.type === 'IDENT') {
      next();
      const lower = tok.value.toLowerCase();
      if (lower === 'activo' || lower === 'si' || lower === 'sí') return true;
      if (lower === 'inactivo' || lower === 'oculto') return false;
      return tok.value;
    }
    return undefined;
  };

  const parseCall = (
    kind: 'trigger' | 'action'
  ): {
    objectName: string;
    methodName: string;
    posArgs: any[];
    namedArgs: Record<string, any>;
    line: number;
    column: number;
  } | null => {
    const first = peek();
    if (first.type !== 'IDENT') {
      errors.push({
        line: first.line,
        column: first.column,
        severity: 'error',
        message: `Se esperaba un objeto o ${kind === 'trigger' ? 'condición' : 'acción'}, se encontró "${first.value || first.type}".`,
      });
      return null;
    }

    next();
    let objectName = '';
    let methodName = first.value;

    if (peek().type === 'DOT') {
      // Check it's Object.Method (not a misplaced period)
      if (peek(1).type === 'IDENT') {
        next(); // consume DOT
        objectName = first.value;
        methodName = next().value;
      }
    }

    const posArgs: any[] = [];
    const namedArgs: Record<string, any> = {};

    if (peek().type === 'LPAREN') {
      const openParen = next();
      while (peek().type !== 'RPAREN' && peek().type !== 'EOF' && peek().type !== 'RBRACE') {
        // Check named arg: IDENT COLON value
        if (peek().type === 'IDENT' && peek(1).type === 'COLON') {
          const argKey = next().value;
          next(); // colon
          const val = parseValue();
          namedArgs[argKey] = val;
        } else {
          const val = parseValue();
          if (val !== undefined) {
            posArgs.push(val);
          } else {
            errors.push({
              line: peek().line,
              column: peek().column,
              severity: 'error',
              message: `Valor de argumento no válido cerca de "${peek().value || peek().type}".`,
            });
            next();
          }
        }
        if (peek().type === 'COMMA') {
          next();
        } else if (peek().type !== 'RPAREN') {
          break;
        }
      }
      if (peek().type === 'RPAREN') {
        next();
      } else {
        errors.push({
          line: openParen.line,
          column: openParen.column,
          severity: 'error',
          message: `Falta cerrar paréntesis ")" en ${methodName}(...).`,
        });
      }
    }

    return {
      objectName,
      methodName,
      posArgs,
      namedArgs,
      line: first.line,
      column: first.column,
    };
  };

  const skipToNextRuleOrFunction = () => {
    while (peek().type !== 'EOF') {
      if (peek().type === 'DOT') {
        next();
        return;
      }
      if (peek().type === 'RBRACE') {
        return;
      }
      if (
        peek().type === 'IDENT' &&
        ['retfunction', 'si', 'cuando', 'when'].includes(peek().value.toLowerCase())
      ) {
        return;
      }
      next();
    }
  };

  const parseRule = (fnName: string, forcedDimension?: '2D' | '3D') => {
    const startTok = peek();
    if (
      startTok.type === 'IDENT' &&
      ['si', 'cuando', 'when', 'if'].includes(startTok.value.toLowerCase())
    ) {
      next();
    }

    const parsedConds: Condition[] = [];
    const parsedActs: Action[] = [];
    let uses3D = forcedDimension === '3D' || ctx.scene?.sceneMode === '3d';

    // Parse 1 or more conditions until '='
    while (peek().type !== 'EOF' && peek().type !== 'EQUALS') {
      const call = parseCall('trigger');
      if (!call) {
        skipToNextRuleOrFunction();
        return;
      }
      const spec = findTriggerSpec(call.methodName);
      if (!spec) {
        const suggestion = findClosestName(
          call.methodName,
          RETSCRIPT_TRIGGER_SPECS.map((s) => s.name)
        );
        errors.push({
          line: call.line,
          column: call.column,
          severity: 'error',
          message: `Condición desconocida "${call.methodName}".${suggestion ? ` ¿Quisiste decir "${suggestion}"?` : ''}`,
        });
      } else {
        const resolvedObj =
          call.objectName ||
          (spec.defaultObject === 'System' ? 'System' : getDefaultActorName(ctx));
        if (spec.is3D) uses3D = true;
        parsedConds.push(
          buildConditionFromCall(resolvedObj, call.methodName, call.posArgs, call.namedArgs, spec, ctx)
        );
      }

      if (
        peek().type === 'AMP' ||
        peek().type === 'PLUS' ||
        peek().type === 'COMMA'
      ) {
        next();
      } else if (
        peek().type === 'IDENT' &&
        ['y', 'and'].includes(peek().value.toLowerCase())
      ) {
        next();
      } else {
        break;
      }
    }

    if (peek().type !== 'EQUALS') {
      errors.push({
        line: startTok.line,
        column: startTok.column,
        severity: 'error',
        message: `Falta el signo "=" entre la condición y la acción en "${fnName}". Sintaxis: Si ... = ... .`,
      });
      skipToNextRuleOrFunction();
      return;
    }
    next(); // consume '='

    // Parse 1 or more actions until '.'
    while (
      peek().type !== 'EOF' &&
      peek().type !== 'DOT' &&
      peek().type !== 'RBRACE'
    ) {
      if (
        peek().type === 'IDENT' &&
        ['retfunction', 'si', 'cuando', 'when'].includes(peek().value.toLowerCase())
      ) {
        break;
      }
      const call = parseCall('action');
      if (!call) break;
      const spec = findActionSpec(call.methodName);
      if (!spec) {
        const suggestion = findClosestName(
          call.methodName,
          RETSCRIPT_ACTION_SPECS.map((s) => s.name)
        );
        errors.push({
          line: call.line,
          column: call.column,
          severity: 'error',
          message: `Acción desconocida "${call.methodName}".${suggestion ? ` ¿Quisiste decir "${suggestion}"?` : ''}`,
        });
      } else {
        const resolvedObj =
          call.objectName ||
          (spec.defaultObject === 'System' ? 'System' : getDefaultActorName(ctx));
        if (spec.is3D) uses3D = true;
        parsedActs.push(
          buildActionFromCall(resolvedObj, call.methodName, call.posArgs, call.namedArgs, spec, ctx)
        );
      }

      if (
        peek().type === 'COMMA' ||
        peek().type === 'SEMICOLON' ||
        peek().type === 'PLUS' ||
        peek().type === 'AMP'
      ) {
        next();
      } else if (
        peek().type === 'IDENT' &&
        ['y', 'and'].includes(peek().value.toLowerCase())
      ) {
        next();
      } else {
        break;
      }
    }

    // Require terminating period '.' (punto final)
    if (peek().type === 'DOT') {
      next();
    } else {
      errors.push({
        line: peek().line || startTok.line,
        column: peek().column || startTok.column,
        severity: 'error',
        message: `Toda regla RetScript debe terminar con punto final "." (en "${fnName}").`,
      });
    }

    if (parsedConds.length > 0 && parsedActs.length > 0) {
      const existingMatch = existingEvents.find(
        (ev, idx) =>
          (ev.retScriptName && ev.retScriptName === fnName && !events.some((e) => e.id === ev.id)) ||
          (!ev.retScriptName && idx === events.length && !events.some((e) => e.id === ev.id))
      );
      events.push({
        id: existingMatch?.id || `ret_${Date.now()}_${events.length}_${Math.floor(Math.random() * 1000)}`,
        conditions: parsedConds,
        actions: parsedActs,
        dimension: forcedDimension || (uses3D ? '3D' : '2D'),
        programmingMode: 'retscript',
        retScriptName: fnName,
      });
    }
  };

  while (peek().type !== 'EOF') {
    let forcedDimension: '2D' | '3D' | undefined;
    if (peek().type === 'AT') {
      if (peek(1).type === 'IDENT') {
        next();
        const tag = next().value.toUpperCase();
        if (tag === '3D') forcedDimension = '3D';
        else if (tag === '2D') forcedDimension = '2D';
      } else if (peek(1).type === 'NUMBER' && peek(2).type === 'IDENT') {
        next();
        const num = next().value;
        const unit = next().value.toUpperCase();
        const tag = `${num}${unit}`;
        if (tag === '3D') forcedDimension = '3D';
        else if (tag === '2D') forcedDimension = '2D';
      }
    }

    const tok = peek();
    if (tok.type === 'IDENT' && tok.value.toLowerCase() === 'retfunction') {
      const fnTok = next();
      let fnName = `RetFn_${functions.length + 1}`;
      if (peek().type === 'IDENT') {
        fnName = next().value;
      } else {
        errors.push({
          line: fnTok.line,
          column: fnTok.column,
          severity: 'error',
          message: 'Se esperaba un nombre después de RetFunction.',
        });
      }

      // Optional empty () on RetFunction Name()
      if (peek().type === 'LPAREN') {
        next();
        while (peek().type !== 'RPAREN' && peek().type !== 'EOF' && peek().type !== 'LBRACE') {
          next();
        }
        if (peek().type === 'RPAREN') next();
      }

      const startEventCount = events.length;

      if (peek().type === 'LBRACE') {
        const openBrace = next();
        while (peek().type !== 'RBRACE' && peek().type !== 'EOF') {
          if (peek().type === 'IDENT' && peek().value.toLowerCase() === 'retfunction') {
            break;
          }
          parseRule(fnName, forcedDimension);
        }
        if (peek().type === 'RBRACE') {
          next();
        } else {
          errors.push({
            line: openBrace.line,
            column: openBrace.column,
            severity: 'error',
            message: `Falta cerrar llave "}" en RetFunction ${fnName}.`,
          });
        }
      } else if (peek().type === 'COLON') {
        next();
        while (
          peek().type !== 'EOF' &&
          !(peek().type === 'IDENT' && peek().value.toLowerCase() === 'retfunction') &&
          peek().type !== 'AT'
        ) {
          parseRule(fnName, forcedDimension);
        }
      } else if (isCallStarter(peek())) {
        parseRule(fnName, forcedDimension);
      } else {
        errors.push({
          line: fnTok.line,
          column: fnTok.column,
          severity: 'error',
          message: `Se esperaba "{" o ":" después de RetFunction ${fnName}.`,
        });
        if (peek().type !== 'EOF') next();
      }

      const ruleCount = events.length - startEventCount;
      if (ruleCount === 0 && errors.length === 0) {
        warnings.push({
          line: fnTok.line,
          column: fnTok.column,
          severity: 'warning',
          message: `RetFunction "${fnName}" no contiene reglas "Si ... = ... ." válidas.`,
        });
      }
      functions.push({
        name: fnName,
        line: fnTok.line,
        ruleCount,
        dimension: forcedDimension || (events.slice(startEventCount).some((e) => e.dimension === '3D') ? '3D' : '2D'),
      });
    } else if (
      tok.type === 'IDENT' &&
      ['si', 'cuando', 'when'].includes(tok.value.toLowerCase())
    ) {
      const fnName = `RetFn_${functions.length + 1}`;
      const startEventCount = events.length;
      parseRule(fnName, forcedDimension);
      functions.push({
        name: fnName,
        line: tok.line,
        ruleCount: events.length - startEventCount,
        dimension: forcedDimension || '2D',
      });
    } else {
      errors.push({
        line: tok.line,
        column: tok.column,
        severity: 'error',
        message: `Se esperaba "RetFunction Nombre { ... }" o "Si ...", se encontró "${tok.value || tok.type}".`,
      });
      next();
    }
  }

  return { events, errors, warnings, functions };
}

export function buildSnippetCall(spec: RetScriptSpec, ctx: RetScriptContext, overrideArg?: string): string {
  const actor = spec.defaultObject === 'System' ? 'System' : getDefaultActorName(ctx);

  if (spec.name === 'OnCollisionWith' || spec.name === 'OnVerticalCollision' || spec.name === 'OnHorizontalCollision') {
    const target = overrideArg || getSecondObjectName(ctx, actor);
    return `${actor}.${spec.name}("${target}")`;
  }
  if (spec.name === 'Distance3DLessThan') {
    const target = overrideArg || getSecondObjectName(ctx, actor);
    return `${actor}.Distance3DLessThan("${target}", 3)`;
  }
  if (spec.name === 'PlayAnimation') {
    const animName = overrideArg || ctx.animations[0]?.name || 'Animacion';
    return `${actor}.PlayAnimation("${animName}")`;
  }
  if (spec.name === 'PlayAnimation3D') {
    const poseName = overrideArg || ctx.poseAnimations[0]?.name || '';
    return `${actor}.PlayAnimation3D("${poseName}", "", "default", 1)`;
  }
  if (spec.name === 'PlaySound' || spec.name === 'SetBackgroundMusic') {
    const audioName = overrideArg || ctx.assets.find((a) => a.type === 'audio')?.name || 'audio';
    const loop = spec.name === 'SetBackgroundMusic' ? 'true' : 'false';
    return `${actor}.${spec.name}("${audioName}", ${loop})`;
  }
  if (spec.name === 'PlayVideo' || spec.name === 'PauseVideo') {
    const vidName = overrideArg || ctx.assets.find((a) => a.type === 'video')?.name || 'video';
    return `${actor}.${spec.name}("${vidName}")`;
  }
  if (spec.name === 'GoToScene' || spec.name === 'IsSceneUnlocked' || spec.name === 'SetSceneUnlocked') {
    const scName = overrideArg || ctx.allScenes.find((s) => s.id !== ctx.scene?.id)?.name || ctx.allScenes[0]?.name || 'Escena';
    if (spec.name === 'SetSceneUnlocked') return `${actor}.SetSceneUnlocked("${scName}", true)`;
    return `${actor}.${spec.name}("${scName}")`;
  }
  if (spec.name === 'CreateObject') {
    const tpl = overrideArg || getSecondObjectName(ctx, actor);
    return `System.CreateObject("${tpl}", 200, 200)`;
  }
  if (spec.name === 'SetUILayer') {
    const lName = overrideArg || ctx.scene?.uiLayers?.[0]?.name || 'HUD';
    return `System.SetUILayer("${lName}", "switch")`;
  }
  if (spec.name === 'IsUILayerVisible') {
    const lName = overrideArg || ctx.scene?.uiLayers?.[0]?.name || 'HUD';
    return `System.IsUILayerVisible("${lName}")`;
  }

  if (spec.paramKeys.length === 0) {
    return `${actor}.${spec.name}()`;
  }

  const args = spec.paramKeys.map((k) => {
    if (overrideArg && (k === 'variable' || k === 'targetObjectName' || k === 'templateObjectName' || k === 'fromObjectName' || k === 'imageUrl')) {
      return formatLiteral(overrideArg);
    }
    if (k === 'variable') return formatLiteral(ctx.globalVariables[0]?.name || 'score');
    if (k === 'targetObjectName') return formatLiteral(getSecondObjectName(ctx, actor));
    if (k === 'templateObjectName') return formatLiteral(getSecondObjectName(ctx, actor));
    if (k === 'fromObjectName') return formatLiteral(getSecondObjectName(ctx, actor));
    if (k === 'parentName') return formatLiteral(getSecondObjectName(ctx, actor));
    if (k === 'behaviorName') return '"Solid"';
    if (k === 'imageUrl') return formatLiteral(ctx.assets.find((a) => a.type === 'image')?.name || '');
    if (k === 'modelUrl') return formatLiteral(ctx.assets.find((a) => a.type === '3d-model')?.name || 'box');
    const def = spec.defaultParams?.[k];
    if (def !== undefined) return formatLiteral(def);
    return '""';
  });

  return `${actor}.${spec.name}(${args.join(', ')})`;
}
