// alt1 base libs, provides all the commonly used methods for image matching and capture
// also gives your editor info about the window.alt1 api
import * as a1lib from "alt1/base";

// tell webpack that this file relies index.html, appconfig.json and icon.png, this makes webpack
// add these files to the output directory
// this works because in /webpack.config.js we told webpack to treat all html, json and imageimports
// as assets
import "./index.html";
import "./appconfig.json";
import "./icon.png";
import "./borda.png";

interface DetectedAbility {
	id: string;
	timestamp: Date;
	x: number;
	y: number;
	squareData?: string; // Base64 data URL of captured 31x31 square
	rotation?: number; // Rotation angle that matched: 0, 90, 180, or 270
}

var output = document.getElementById("output");

// Queue of detected abilities (max 30 items, FIFO)
var abilities: DetectedAbility[] = [];
const MAX_ABILITIES = 30;

var isMonitoring = false;
var monitorInterval: NodeJS.Timeout | null = null;

// Map to track recent detections for deduplication (position -> timestamp)
var recentDetections: Map<string, number> = new Map();
const DEDUP_COOLDOWN_MS = 500; // Prevent duplicate detections within 500ms at same position

// Border image - loaded dynamically
var borderImageData: ImageData | null = null;
const SQUARE_SIZE = 29; // Size of square to capture: 31x31 pixels
const SQUARE_OFFSET = 2; // Offset from border image position based on rotation

// Load border image - webpack will process the import
declare const bordaPng: string; // This will be the URL from webpack

// Load border image
async function loadBorderImage(): Promise<ImageData | null> {
	if (borderImageData) {
		return borderImageData;
	}
	
	try {
		// Try to use the imported image URL from webpack
		// If that doesn't work, try require
		let bordaUrl: string;
		try {
			bordaUrl = require("./borda.png");
		} catch (e) {
			// If require doesn't work, try the direct import variable
			// This will be set by webpack
			bordaUrl = (window as any).__bordaPng || "./borda.png";
		}
		
		borderImageData = await a1lib.ImageDetect.imageDataFromUrl(bordaUrl);
		console.log(`[Ability Tracker] Border image loaded: ${borderImageData.width}x${borderImageData.height}`);
		return borderImageData;
	} catch (e) {
		console.error("[Ability Tracker] Error loading border image:", e);
		console.error("[Ability Tracker] Make sure borda.png exists in src/ folder");
		return null;
	}
}

// Rotate ImageData by degrees (0, 90, 180, 270)
function rotateImage(img: ImageData, degrees: number): ImageData {
	if (degrees === 0) return img;
	
	const w = img.width;
	const h = img.height;
	let rotated: ImageData;
	
	if (degrees === 90 || degrees === 270) {
		// Rotate 90° or 270° - swap width and height
		rotated = new ImageData(h, w);
	} else {
		// Rotate 180° - same dimensions
		rotated = new ImageData(w, h);
	}
	
	const src = img.data;
	const dst = rotated.data;
	
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const srcIdx = (y * w + x) * 4;
			let dstIdx: number;
			let newX: number, newY: number;
			
			if (degrees === 90) {
				newX = h - 1 - y;
				newY = x;
			} else if (degrees === 180) {
				newX = w - 1 - x;
				newY = h - 1 - y;
			} else if (degrees === 270) {
				newX = y;
				newY = w - 1 - x;
			} else {
				newX = x;
				newY = y;
			}
			
			dstIdx = (newY * rotated.width + newX) * 4;
			
			dst[dstIdx] = src[srcIdx];
			dst[dstIdx + 1] = src[srcIdx + 1];
			dst[dstIdx + 2] = src[srcIdx + 2];
			dst[dstIdx + 3] = src[srcIdx + 3];
		}
	}
	
	return rotated;
}

// Sistema de fila para mensagens de overlay (evita flood)
interface OverlayMessage {
	text: string;
	color: number;
	size: number;
	x: number;
	y: number;
	duration: number;
}

var overlayQueue: OverlayMessage[] = [];
var isShowingOverlay = false;

// Estado de confirmação do reset
var isResetConfirming = false;

// Sistema de log de eventos
interface EventLog {
	timestamp: Date;
	message: string;
	type: 'success' | 'info' | 'warning' | 'error';
}

var eventLogs: EventLog[] = [];
const MAX_EVENT_LOGS = 100; // Mantém apenas os últimos 100 eventos

// Sistema de tradução/i18n
type Language = 'en' | 'pt' | 'es' | 'de';

interface Translations {
	status: string;
	events: string;
	abilitiesTitle: string;
	detected: string;
	startMonitoring: string;
	stopMonitoring: string;
	reset: string;
	none: string;
	eventLog: string;
	noEvents: string;
	monitoringStarted: string;
	monitoringStopped: string;
	abilityDetected: string;
	stateReset: string;
	alt1NotDetected: string;
	alt1AddApp: string;
	[key: string]: string;
}

const translations: Record<Language, Translations> = {
	en: {
		status: "Status",
		events: "Events",
		abilitiesTitle: "Detected Abilities",
		detected: "Detected",
		startMonitoring: "Start Monitoring",
		stopMonitoring: "Stop Monitoring",
		reset: "Reset",
		none: "none",
		eventLog: "Event Log",
		noEvents: "No events yet",
		monitoringStarted: "Monitoring started! Scanning canvas for abilities.",
		monitoringStopped: "Monitoring stopped",
		abilityDetected: "Ability detected",
		stateReset: "State reset - all abilities cleared",
		alt1NotDetected: "Alt1 not detected, click",
		alt1AddApp: "here",
		addToAlt1Btn: "Alt1 not detected, click to add this app to Alt1",
		toAddApp: "to add this app to Alt1",
		monitoringActive: "Monitoring already active",
		needsAlt1: "You need to run this in Alt1 to monitor abilities",
		noPixelPermission: "Pixel capture permission not enabled",
		alt1NotAvailable: "Alt1 not available or no permission",
		confirmReset: "Confirm reset",
		confirmResetTitle: "Confirm reset",
		resetCompleted: "Reset completed",
		position: "Position",
		time: "Time",
		detectedAt: "Detected at",
		rotation: "Rotation",
	},
	pt: {
		status: "Status",
		events: "Eventos",
		abilitiesTitle: "Habilidades Detectadas",
		detected: "Detectadas",
		startMonitoring: "Iniciar Monitoramento",
		stopMonitoring: "Parar Monitoramento",
		reset: "Resetar",
		none: "nenhum",
		eventLog: "Log de Eventos",
		noEvents: "Nenhum evento ainda",
		monitoringStarted: "Monitoramento iniciado! Escaneando canvas para habilidades.",
		monitoringStopped: "Monitoramento parado",
		abilityDetected: "Habilidade detectada",
		stateReset: "Estado resetado - todas as habilidades limpas",
		alt1NotDetected: "Alt1 não detectado, clique",
		alt1AddApp: "aqui",
		addToAlt1Btn: "Alt1 não detectado, clique para adicionar este app ao Alt1",
		toAddApp: "para adicionar este app ao Alt1",
		monitoringActive: "Monitoramento já está ativo",
		needsAlt1: "Você precisa executar isso no Alt1 para monitorar habilidades",
		noPixelPermission: "Permissão de captura de pixels não está habilitada",
		alt1NotAvailable: "Alt1 não disponível ou sem permissão",
		confirmReset: "Confirmar reset",
		confirmResetTitle: "Confirmar reset",
		resetCompleted: "Reset concluído",
		position: "Posição",
		time: "Hora",
		detectedAt: "Detectado em",
		rotation: "Rotação",
	},
	es: {
		status: "Estado",
		events: "Eventos",
		abilitiesTitle: "Habilidades Detectadas",
		detected: "Detectadas",
		startMonitoring: "Iniciar monitoreo",
		stopMonitoring: "Detener monitoreo",
		reset: "Reiniciar",
		none: "ninguno",
		eventLog: "Registro de eventos",
		noEvents: "Aún no hay eventos",
		monitoringStarted: "¡Monitoreo iniciado! Escaneando canvas para habilidades.",
		monitoringStopped: "Monitoreo detenido",
		abilityDetected: "Habilidad detectada",
		stateReset: "Estado reiniciado - todas las habilidades limpiadas",
		alt1NotDetected: "Alt1 no detectado, haz clic",
		alt1AddApp: "aquí",
		addToAlt1Btn: "Alt1 no detectado, haz clic para añadir esta app a Alt1",
		toAddApp: "para añadir esta app a Alt1",
		monitoringActive: "El monitoreo ya está activo",
		needsAlt1: "Necesitas ejecutar esto en Alt1 para monitorear habilidades",
		noPixelPermission: "Permiso de captura de píxeles no habilitado",
		alt1NotAvailable: "Alt1 no disponible o sin permiso",
		confirmReset: "Confirmar reinicio",
		confirmResetTitle: "Confirmar reinicio",
		resetCompleted: "Reinicio completado",
		position: "Posición",
		time: "Hora",
		detectedAt: "Detectado en",
		rotation: "Rotación",
	},
	de: {
		status: "Status",
		events: "Ereignisse",
		abilitiesTitle: "Erkannte Fähigkeiten",
		detected: "Erkannt",
		startMonitoring: "Überwachung starten",
		stopMonitoring: "Überwachung stoppen",
		reset: "Zurücksetzen",
		none: "keine",
		eventLog: "Ereignisprotokoll",
		noEvents: "Noch keine Ereignisse",
		monitoringStarted: "Überwachung gestartet! Canvas nach Fähigkeiten scannen.",
		monitoringStopped: "Überwachung gestoppt",
		abilityDetected: "Fähigkeit erkannt",
		stateReset: "Status zurückgesetzt - alle Fähigkeiten gelöscht",
		alt1NotDetected: "Alt1 nicht erkannt, klicke",
		alt1AddApp: "hier",
		addToAlt1Btn: "Alt1 nicht erkannt, klicke um diese App zu Alt1 hinzuzufügen",
		toAddApp: "um diese App zu Alt1 hinzuzufügen",
		monitoringActive: "Überwachung bereits aktiv",
		needsAlt1: "In Alt1 ausführen, um Fähigkeiten zu überwachen",
		noPixelPermission: "Berechtigung zur Pixelaufnahme fehlt",
		alt1NotAvailable: "Alt1 nicht verfügbar oder keine Berechtigung",
		confirmReset: "Zurücksetzen bestätigen",
		confirmResetTitle: "Zurücksetzen bestätigen",
		resetCompleted: "Zurücksetzen abgeschlossen",
		position: "Position",
		time: "Zeit",
		detectedAt: "Erkannt um",
		rotation: "Rotation",
	}
};

var currentLanguage: Language = 'en';

function t(key: string): string {
	return translations[currentLanguage][key] || key;
}

function setLanguage(lang: Language) {
	currentLanguage = lang;
	saveLanguagePreference(lang);
	updateUI();
}

function loadLanguagePreference(): Language {
	try {
		const saved = localStorage.getItem('ability-tracker-language');
		if (saved === 'en' || saved === 'pt' || saved === 'es' || saved === 'de') {
			return saved;
		}
	} catch (e) {
		console.error("Error loading language preference:", e);
	}
	return 'en';
}

function saveLanguagePreference(lang: Language) {
	try {
		localStorage.setItem('ability-tracker-language', lang);
	} catch (e) {
		console.error("Error saving language preference:", e);
	}
}

// Adiciona um evento ao log
function addEventLog(message: string, type: 'success' | 'info' | 'warning' | 'error' = 'info') {
	const event: EventLog = {
		timestamp: new Date(),
		message,
		type
	};
	
	eventLogs.push(event);
	
	// Limita o número de eventos armazenados
	if (eventLogs.length > MAX_EVENT_LOGS) {
		eventLogs.shift();
	}
	
	// Atualiza a aba de eventos se estiver visível
	updateEventsTab();
}

// Mostra uma mensagem na fila de overlays
function showOverlayQueued(text: string, color: number = a1lib.mixColor(16, 185, 129), size: number = 24, duration: number = 2000) {
	if (!window.alt1) return;
	
	const message: OverlayMessage = {
		text,
		color,
		size,
		x: Math.round(alt1.rsWidth / 2),
		y: Math.round(alt1.rsHeight / 2),
		duration
	};
	
	overlayQueue.push(message);
	processOverlayQueue();
}

// Processa a fila de overlays (mostra apenas uma por vez)
function processOverlayQueue() {
	if (!window.alt1 || isShowingOverlay || overlayQueue.length === 0) {
		return;
	}
	
	isShowingOverlay = true;
	const message = overlayQueue.shift()!;
	
	alt1.overLayTextEx(
		message.text,
		message.color,
		message.size,
		message.x,
		message.y,
		message.duration,
		"",
		true,
		true
	);
	
	// Após a duração, processa a próxima mensagem
	setTimeout(() => {
		isShowingOverlay = false;
		processOverlayQueue();
	}, message.duration);
}

// Carrega o estado salvo das habilidades
function loadState() {
	const saved = localStorage.getItem("abilities-state");
	if (saved) {
		try {
			const parsed = JSON.parse(saved);
			// Convert timestamp strings back to Date objects
			abilities = parsed.map((a: any) => ({
				...a,
				timestamp: new Date(a.timestamp)
			}));
			// Enforce max limit
			if (abilities.length > MAX_ABILITIES) {
				abilities = abilities.slice(-MAX_ABILITIES);
			}
		} catch (e) {
			console.error("Error loading state:", e);
		}
	}
	// Clean up old zygomite state if it exists
	try {
		localStorage.removeItem("zygomites-state");
		localStorage.removeItem("zygomite-tracker-language");
	} catch (e) {
		// Ignore errors
	}
}

// Salva o estado das habilidades
function saveState() {
	localStorage.setItem("abilities-state", JSON.stringify(abilities));
}

// Detect border image with rotations and capture square
async function detectBorderImage(): Promise<{ x: number; y: number; rotation: number; squareData: string } | null> {
	if (!window.alt1 || !alt1.permissionPixel) {
		return null;
	}

	try {
		// Load border image if not already loaded
		const borderImg = await loadBorderImage();
		if (!borderImg) {
			console.warn("[Ability Tracker] Border image not loaded");
			return null;
		}

		const width = alt1.rsWidth || 1920;
		const height = alt1.rsHeight || 1080;
		
		// Capture screen - use captureHoldFullRs to get ImgRef for findSubimage
		const screenImg = a1lib.captureHoldFullRs();
		if (!screenImg) {
			console.warn("[Ability Tracker] Screen capture returned null");
			return null;
		}
		
		// Try all rotations: 0°, 90°, 180°, 270°
		const rotations = [0, 90, 180, 270];
		
		for (const rotation of rotations) {
			try {
				// Rotate border image
				const rotatedBorder = rotateImage(borderImg, rotation);
				
				// Search for rotated border in screen
				const matches = a1lib.findSubimage(screenImg, rotatedBorder);
				
				if (matches && matches.length > 0) {
					// Use first match
					const match = matches[0];
					
					// Calculate square position based on rotation
					let squareX: number, squareY: number;
					
					if (rotation === 0) {
						// Original: 2 pixels to the right
						squareX = match.x + rotatedBorder.width + SQUARE_OFFSET;
						squareY = match.y;
					} else if (rotation === 90) {
						// Rotated 90°: 2 pixels below
						squareX = match.x;
						squareY = match.y + rotatedBorder.height + SQUARE_OFFSET;
					} else if (rotation === 180) {
						// Rotated 180°: 2 pixels to the left
						squareX = match.x - SQUARE_SIZE - SQUARE_OFFSET;
						squareY = match.y;
					} else { // 270
						// Rotated 270°: 2 pixels above
						squareX = match.x;
						squareY = match.y - SQUARE_SIZE - SQUARE_OFFSET;
					}
					
					// Ensure square is within screen bounds
					if (squareX < 0 || squareY < 0 || 
					    squareX + SQUARE_SIZE > width || 
					    squareY + SQUARE_SIZE > height) {
						console.warn(`[Ability Tracker] Square position out of bounds: (${squareX}, ${squareY})`);
						continue; // Try next rotation
					}
					
					// Capture the 31x31 square
					const squareImg = a1lib.capture(squareX, squareY, SQUARE_SIZE, SQUARE_SIZE);
					if (!squareImg) {
						console.warn("[Ability Tracker] Failed to capture square");
						continue;
					}
					
					// Convert ImageData to base64 data URL
					const squareData = imageDataToBase64(squareImg);
					
					console.log(`[Ability Tracker] ✓ Border found at (${match.x}, ${match.y}) with rotation ${rotation}°, square at (${squareX}, ${squareY})`);
					
					return {
						x: squareX,
						y: squareY,
						rotation: rotation,
						squareData: squareData
					};
				}
			} catch (e) {
				console.error(`[Ability Tracker] Error checking rotation ${rotation}°:`, e);
				continue;
			}
		}
		
		return null;
	} catch (e) {
		console.error("[Ability Tracker] Error detecting border image:", e);
		return null;
	}
}

// Convert ImageData to base64 data URL
function imageDataToBase64(img: ImageData): string {
	const canvas = document.createElement('canvas');
	canvas.width = img.width;
	canvas.height = img.height;
	const ctx = canvas.getContext('2d');
	if (!ctx) return '';
	
	ctx.putImageData(img, 0, 0);
	return canvas.toDataURL('image/png');
}

// Check for ability detection with deduplication
async function checkForAbility() {
	if (!window.alt1 || !alt1.permissionPixel) {
		return;
	}
	
	const detection = await detectBorderImage();
	
	if (!detection) {
		return;
	}
	
	console.log(`[Ability Tracker] ✓ Detection found at (${detection.x}, ${detection.y}) with rotation ${detection.rotation}°`);

	const posKey = `${detection.x},${detection.y},${detection.rotation}`;
	const now = Date.now();
	
	// Check if we recently detected at this position
	const lastDetection = recentDetections.get(posKey);
	if (lastDetection && (now - lastDetection) < DEDUP_COOLDOWN_MS) {
		return; // Skip duplicate detection
	}

	// Update recent detections map (clean old entries)
	recentDetections.set(posKey, now);
	if (recentDetections.size > 100) {
		// Clean up old entries
		const cutoff = now - DEDUP_COOLDOWN_MS * 10;
		const keysToDelete: string[] = [];
		recentDetections.forEach((timestamp, key) => {
			if (timestamp < cutoff) {
				keysToDelete.push(key);
			}
		});
		keysToDelete.forEach(key => recentDetections.delete(key));
	}

	// Add ability to queue
	const ability: DetectedAbility = {
		id: `${Date.now()}-${Math.random()}`,
		timestamp: new Date(),
		x: detection.x,
		y: detection.y,
		rotation: detection.rotation,
		squareData: detection.squareData
	};

	addAbility(ability);
}

// Add ability to queue (max 30, remove oldest)
function addAbility(ability: DetectedAbility) {
	abilities.push(ability);
	
	// Remove oldest if exceeds max
	if (abilities.length > MAX_ABILITIES) {
		abilities.shift();
	}
	
	saveState();
	updateUI();
	
	// Show overlay notification
	showOverlayQueued(
		`${t('abilityDetected')} at (${ability.x}, ${ability.y})!`,
		a1lib.mixColor(245, 158, 11), // golden
		24,
		2000
	);
	
	// Add to event log
	const timeStr = ability.timestamp.toLocaleTimeString();
	addEventLog(`<strong>✓ ${t('abilityDetected')}</strong> at (${ability.x}, ${ability.y}) - ${timeStr}`, 'success');
}

// Clear all abilities
export function clearAbilities() {
	abilities = [];
	recentDetections.clear();
	saveState();
	updateUI();
	addEventLog(t('stateReset'), 'warning');
}

// Inicia o monitoramento
export function startMonitoring() {
	if (isMonitoring) {
		addEventLog(t('monitoringActive'), 'warning');
		return;
	}

	if (!window.alt1) {
		addEventLog(t('needsAlt1'), 'error');
		return;
	}

	if (!alt1.permissionPixel) {
		addEventLog(t('noPixelPermission'), 'error');
		return;
	}

	isMonitoring = true;
	addEventLog(`<strong>${t('monitoringStarted')}</strong>`, 'info');
	
	// Mostra mensagem no centro da tela
	showOverlayQueued(
		currentLanguage === 'en' ? 'Monitoring Started' : 'Monitoramento Iniciado',
		a1lib.mixColor(16, 185, 129), // verde
		24,
		2000
	);
	
	updateUI(); // Atualiza a UI para mostrar o botão de pause
	
	// Verifica a cada 150ms
	monitorInterval = setInterval(() => {
		checkForAbility();
	}, 150);
}

// Para o monitoramento
export function stopMonitoring() {
	if (!isMonitoring) {
		return;
	}

	isMonitoring = false;
	if (monitorInterval) {
		clearInterval(monitorInterval);
		monitorInterval = null;
	}
	
	addEventLog(t('monitoringStopped'), 'info');
	
	// Mostra mensagem no centro da tela
	showOverlayQueued(
		currentLanguage === 'en' ? 'Monitoring Stopped' : 'Monitoramento Parado',
		a1lib.mixColor(239, 68, 68), // vermelho
		24,
		2000
	);
	
	updateUI(); // Atualiza a UI para mostrar o botão de play
}

// Mostra confirmação do reset
export function resetAbilities() {
	isResetConfirming = true;
	updateUI();
}

// Confirma e executa o reset
export function confirmReset() {
	isResetConfirming = false;
	clearAbilities();
	
	// Mostra mensagem no centro da tela
	showOverlayQueued(
		t('resetCompleted'),
		a1lib.mixColor(245, 158, 11), // amarelo/laranja
		24,
		2000
	);
}

// Cancela a confirmação do reset
export function cancelReset() {
	isResetConfirming = false;
	updateUI();
}

// Atualiza a interface visual com sistema de abas
function updateUI() {
	const statusDiv = document.getElementById("status") || createStatusDiv();
	const detectedCount = abilities.length;
	
	const nextLangOrder: Language[] = ['en', 'pt', 'es', 'de'];
	const nextLang = nextLangOrder[(nextLangOrder.indexOf(currentLanguage) + 1) % nextLangOrder.length];
	const flagFor: Record<Language, string> = { en: 'fi fi-us', pt: 'fi fi-br', es: 'fi fi-es', de: 'fi fi-de' };
	const langButtonClass = flagFor[nextLang];
	const langButtonTitle = currentLanguage === 'en' ? 'Switch to Portuguese' : 'Switch to English';
	
	statusDiv.innerHTML = `
		<div class="menubar" style="margin-bottom:4px;">
			<div>
				<div id="tab-events" onclick="switchTab('events')" class="contenttab">${t('events')} (${eventLogs.length})</div>
				<div id="tab-status" onclick="switchTab('status')" class="contenttab activetab">${t('status')}</div>
			</div>
		</div>

		<div id="tab-content-status" class="tab-content" style="display:block;">
			<h3 style="text-align:center; margin:0 0 8px 0;">${t('abilitiesTitle')}</h3>

			<div class="possibleswrapper" style="max-height:400px; overflow-y:auto;">
				${abilities.length === 0 ? `
					<div style="text-align:center; padding:20px; color:#9ca3af;">${t('noEvents')}</div>
				` : `
					<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(120px, 1fr)); gap:8px; padding:8px;">
						${abilities.slice().reverse().map((ability) => {
							const timeStr = ability.timestamp.toLocaleTimeString();
							const rotationText = ability.rotation !== undefined ? `${ability.rotation}°` : '';
							return `
								<div style="border:1px solid #374151; border-radius:4px; padding:8px; background:#1f2937; cursor:pointer; display:flex; flex-direction:column; align-items:center;" 
									 onclick="TestApp.showAbilityDetails(${ability.x}, ${ability.y})"
									 title="${t('position')}: (${ability.x}, ${ability.y})${ability.rotation !== undefined ? ` - ${t('rotation')}: ${rotationText}` : ''} - ${t('time')}: ${timeStr}">
									${ability.squareData ? `
										<img src="${ability.squareData}" style="width:31px; height:31px; image-rendering:pixelated; image-rendering:crisp-edges; border:1px solid #4b5563; margin-bottom:4px;" alt="Captured square" />
									` : `
										<div style="width:31px; height:31px; background:#374151; border:1px solid #4b5563; margin-bottom:4px; display:flex; align-items:center; justify-content:center; font-size:8px; color:#9ca3af;">N/A</div>
									`}
									<div style="font-size:10px; color:#9ca3af; margin-bottom:2px;">${t('detectedAt')}</div>
									<div style="font-size:11px; color:#e5e7eb; font-weight:bold; text-align:center;">(${ability.x}, ${ability.y})</div>
									${ability.rotation !== undefined ? `<div style="font-size:9px; color:#9ca3af; margin-top:2px;">${rotationText}</div>` : ''}
									<div style="font-size:8px; color:#6b7280; margin-top:4px;">${timeStr}</div>
								</div>
							`;
						}).join('')}
					</div>
				`}
			</div>
			<div class="suggestbar" style="justify-content:space-between; align-items:center; margin-top:6px;">
				<div class="suggestentry">
					<div class="suggesthead">${t('detected')}: </div>
					<div class="suggestvalue">${detectedCount}/${MAX_ABILITIES}</div>
				</div>
				<div style="display:flex; gap:4px;">
					${isMonitoring ? `
						<div onclick='TestApp.stopMonitoring()' class="menubutton nisbutton2" title="${t('stopMonitoring')}">
							<i class="bi bi-pause-fill"></i>
						</div>
					` : `
						<div onclick='TestApp.startMonitoring()' class="menubutton nisbutton2" title="${t('startMonitoring')}">
							<i class="bi bi-play-fill"></i>
						</div>
					`}
					${isResetConfirming ? `
						<div 
							id="reset-confirm-btn"
							onclick='TestApp.confirmReset()' 
							onmouseleave='TestApp.cancelReset()'
							class="menubutton nisbutton2" 
							title="${t('confirmResetTitle')}">
							<i class="bi bi-check-lg"></i>
						</div>
					` : `
						<div onclick='TestApp.resetAbilities()' class="menubutton nisbutton2" title="${t('reset')}">
							<i class="bi bi-arrow-clockwise"></i>
						</div>
					`}
					<div onclick='TestApp.toggleLanguage()' class="menubutton nisbutton2" title="${langButtonTitle}">
						<span class="${langButtonClass}" style="display:inline-block; height:16px; width:24px;"></span>
					</div>
				</div>
			</div>
		</div>

		<div id="tab-content-events" class="tab-content" style="display:none;">
			<h3 style="margin:0 0 6px 0;">${t('eventLog')}</h3>
			<div id="events-list" style="max-height:400px; overflow-y:auto;">
				${renderEventsList()}
			</div>
		</div>
	`;
}

// Renderiza a lista de eventos
function renderEventsList(): string {
	if (eventLogs.length === 0) {
		return `<div style="text-align:center; padding:20px; color:#9ca3af;">${t('noEvents')}</div>`;
	}
	
	return eventLogs.slice().reverse().map(event => {
		const timeStr = event.timestamp.toLocaleTimeString();
		const colorMap = {
			success: 'border-emerald-500',
			info: 'border-blue-500',
			warning: 'border-amber-500',
			error: 'border-red-500'
		};
		const iconMap = {
			success: 'bi-check-circle-fill',
			info: 'bi-info-circle-fill',
			warning: 'bi-exclamation-triangle-fill',
			error: 'bi-x-circle-fill'
		};
		
		return `
			<div style="padding:8px; background:#1f2937; border-left:4px solid; ${event.type === 'success' ? 'border-color:#10b981' : event.type === 'info' ? 'border-color:#3b82f6' : event.type === 'warning' ? 'border-color:#f59e0b' : 'border-color:#ef4444'}; margin-bottom:4px; border-radius:2px; display:flex; align-items:center; gap:8px;">
				<span style="font-size:10px; color:#9ca3af;">[${timeStr}]</span>
				<i class="bi ${iconMap[event.type]}" style="color:${event.type === 'success' ? '#10b981' : event.type === 'info' ? '#3b82f6' : event.type === 'warning' ? '#f59e0b' : '#ef4444'}"></i>
				<span style="color:#e5e7eb; flex:1;">${event.message}</span>
			</div>
		`;
	}).join('');
}

// Atualiza apenas a aba de eventos (mais eficiente que recriar toda a UI)
function updateEventsTab() {
	const eventsList = document.getElementById("events-list");
	const tabEvents = document.getElementById("tab-events");
	
	if (eventsList) {
		eventsList.innerHTML = renderEventsList();
		// Auto-scroll para o último evento
		eventsList.scrollTop = eventsList.scrollHeight;
	}
	
	if (tabEvents) {
		tabEvents.textContent = `${t('events')} (${eventLogs.length})`;
	}
}

// Função global para trocar de aba
(window as any).switchTab = function(tabName: 'status' | 'events') {
	// Atualiza botões
	const tabStatus = document.getElementById("tab-status");
	const tabEvents = document.getElementById("tab-events");
	const contentStatus = document.getElementById("tab-content-status");
	const contentEvents = document.getElementById("tab-content-events");
	
	if (tabName === 'status') {
		if (tabStatus) {
			tabStatus.className = "contenttab activetab";
			tabStatus.textContent = t('status');
		}
		if (tabEvents) {
			tabEvents.className = "contenttab";
			tabEvents.textContent = `${t('events')} (${eventLogs.length})`;
		}
		if (contentStatus) contentStatus.setAttribute('style', 'display:block;');
		if (contentEvents) contentEvents.setAttribute('style', 'display:none;');
	} else if (tabName === 'events') {
		if (tabStatus) {
			tabStatus.className = "contenttab";
			tabStatus.textContent = t('status');
		}
		if (tabEvents) {
			tabEvents.className = "contenttab activetab";
			tabEvents.textContent = `${t('events')} (${eventLogs.length})`;
		}
		if (contentStatus) contentStatus.setAttribute('style', 'display:none;');
		if (contentEvents) contentEvents.setAttribute('style', 'display:block;');
		// Atualiza eventos quando a aba é aberta
		updateEventsTab();
	}
};

function createStatusDiv(): HTMLElement {
	const div = document.createElement("div");
	div.id = "status";
	div.className = "p-4 bg-gray-800 rounded-lg";
	output.appendChild(div);
	return div;
}

// Função para mostrar detalhes de uma habilidade
export function showAbilityDetails(x: number, y: number) {
	const ability = abilities.find(a => a.x === x && a.y === y);
	if (ability) {
		const timeStr = ability.timestamp.toLocaleString();
		showOverlayQueued(
			`Ability at (${x}, ${y}) - ${timeStr}`,
			a1lib.mixColor(245, 158, 11),
			20,
			3000
		);
	}
}

// Função para trocar idioma
export function toggleLanguage() {
	const order: Language[] = ['en', 'pt', 'es', 'de'];
	const idx = order.indexOf(currentLanguage);
	const next = order[(idx + 1) % order.length];
	currentLanguage = next;
	setLanguage(currentLanguage);
}

// Inicialização
loadState();
currentLanguage = loadLanguagePreference();
updateUI();

// Expose functions globally as TestApp for UI onclick handlers
(window as any).TestApp = {
	startMonitoring,
	stopMonitoring,
	resetAbilities,
	confirmReset,
	cancelReset,
	showAbilityDetails,
	toggleLanguage
};

//check if we are running inside alt1 by checking if the alt1 global exists
if (window.alt1) {
	//tell alt1 about the app
	//this makes alt1 show the add app button when running inside the embedded browser
	//also updates app settings if they are changed
	alt1.identifyAppUrl("./appconfig.json");
} else {
	let addappurl = `alt1://addapp/${new URL("./appconfig.json", document.location.href).href}`;
	output.insertAdjacentHTML("beforeend", `
		<div class="p-4 bg-gray-800 rounded-lg my-4" style="text-align:center;">
			<a href='${addappurl}' style="text-decoration:none;" class="menubutton nisbutton2" style="display:inline-block; width:auto;">${t('addToAlt1Btn')}</a>
		</div>
	`);
}
