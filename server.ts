import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  INITIAL_STATE,
  INITIAL_USER_RECORDS,
  type StoredUserRecord,
} from './src/data/seedData.ts';
import type {
  AgentWorkflowProposal,
  Disaster,
  EmergencyRequest,
  NotificationItem,
  ProposedAllocation,
  RescueNetState,
  SupplyItem,
  UrgencyLevel,
  UserAccount,
  UserRole,
  Vehicle,
  VehicleStatus,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'rescuenet-db.json');

interface PersistedDatabase {
  state: RescueNetState;
  userRecords: StoredUserRecord[];
}

function createInitialDb(): PersistedDatabase {
  return {
    state: structuredClone(INITIAL_STATE),
    userRecords: structuredClone(INITIAL_USER_RECORDS),
  };
}

function loadDb(): PersistedDatabase {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      if (parsed && parsed.state && Array.isArray(parsed.userRecords)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to load DB, reinitializing seed state:', err);
  }
  const initial = createInitialDb();
  saveDb(initial);
  return initial;
}

function saveDb(db: PersistedDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist DB:', err);
  }
}

let db = loadDb();

// Ephemeral session tokens mapped to user IDs
const sessions = new Map<string, string>();

function sanitizeUser(record: StoredUserRecord): UserAccount {
  const { password: _p, ...safe } = record;
  return safe;
}

function syncUsersToState() {
  db.state.users = db.userRecords.map(sanitizeUser);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function addNotification(item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) {
  db.state.notifications.unshift({
    id: `not-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toISOString(),
    read: false,
    ...item,
  });
  db.state.notifications = db.state.notifications.slice(0, 60);
}

function addActivity(
  actor: string,
  action: string,
  category: 'dispatch' | 'inventory' | 'ai_agent' | 'disaster' | 'delivery',
  detail: string
) {
  db.state.activities.unshift({
    id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toISOString(),
    actor,
    action,
    category,
    detail,
  });
  db.state.activities = db.state.activities.slice(0, 80);
}

function checkLowStockNotifications(item: SupplyItem) {
  if (item.quantity <= item.minThreshold) {
    addNotification({
      type: 'low_inventory',
      title: `Low Stock Alert: ${item.category}`,
      message: `${item.name} at ${item.warehouseName} is down to ${item.quantity} ${item.unit} (threshold: ${item.minThreshold}).`,
      relatedId: item.id,
    });
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      message:
        'Gemini API key is not configured on the server. Please add GEMINI_API_KEY in Settings > Secrets to enable live Gemini AI responses.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message:
        'Gemini API rejected the key (PERMISSION_DENIED / API_KEY_INVALID). Check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Gemini API rate limit or quota exceeded (RESOURCE_EXHAUSTED). Please retry shortly or check your billing quota in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: `Gemini API request failed: ${msg}`,
  };
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT');
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

function parseGeminiJson<T>(raw: string | undefined): T {
  const cleaned = (raw ?? '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
}

function compactRequestForPrompt(reqItem?: EmergencyRequest) {
  if (!reqItem) return null;
  return {
    id: reqItem.id,
    requesterName: reqItem.requesterName,
    locationName: reqItem.locationName,
    lat: reqItem.lat,
    lng: reqItem.lng,
    disasterType: reqItem.disasterType,
    peopleAffected: reqItem.peopleAffected,
    requiredSupplies: reqItem.requiredSupplies,
    description: reqItem.description,
    urgency: reqItem.urgency,
    status: reqItem.status,
    assignedWarehouseId: reqItem.assignedWarehouseId ?? null,
    assignedVehicleId: reqItem.assignedVehicleId ?? null,
  };
}

async function fetchOsrmOrFallbackRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<{
  distanceKm: number;
  etaMinutes: number;
  routeType: 'OSRM Live Route' | 'Simulated Direct Corridor (Unverified)';
  safetyNote: string;
  coordinates: [number, number][];
}> {
  const straightKm = Math.max(1.2, Number(haversineKm(fromLat, fromLng, toLat, toLng).toFixed(1)));
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[];
      };
      const route = data.routes?.[0];
      if (route && route.geometry?.coordinates?.length) {
        const coords: [number, number][] = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        const distanceKm = Number((route.distance / 1000).toFixed(1));
        const etaMinutes = Math.max(8, Math.round(route.duration / 60));
        return {
          distanceKm,
          etaMinutes,
          routeType: 'OSRM Live Route',
          safetyNote:
            'Road geometry fetched from OpenStreetMap OSRM. Live floodwater depth or landslide blockage is unverified — confirm passability with local responders.',
          coordinates: coords,
        };
      }
    }
  } catch {
    // Fallback to simulated corridor clearly labeled as unverified
  }

  const midLat = (fromLat + toLat) / 2 + 0.008;
  const midLng = (fromLng + toLng) / 2 - 0.008;
  return {
    distanceKm: Number((straightKm * 1.24).toFixed(1)),
    etaMinutes: Math.max(12, Math.round(((straightKm * 1.24) / 32) * 60)),
    routeType: 'Simulated Direct Corridor (Unverified)',
    safetyNote:
      'Simulated fallback corridor (OSRM unreachable). Unverified route — do not assume road safety without field verification.',
    coordinates: [
      [fromLat, fromLng],
      [midLat, midLng],
      [toLat, toLng],
    ],
  };
}

function buildDeterministicProposalBase(reqItem: EmergencyRequest) {
  // Choose nearest warehouse that has any matching stock
  const warehousesRanked = [...db.state.warehouses]
    .map((wh) => {
      const dist = haversineKm(wh.lat, wh.lng, reqItem.lat, reqItem.lng);
      const stockInWh = db.state.inventory.filter((inv) => inv.warehouseId === wh.id);
      let matchCount = 0;
      for (const need of reqItem.requiredSupplies) {
        const found = stockInWh.find((s) => s.category === need.category && s.quantity > 0);
        if (found) matchCount += 1;
      }
      return { wh, dist, matchCount };
    })
    .sort((a, b) => b.matchCount - a.matchCount || a.dist - b.dist);

  const bestWarehouse = warehousesRanked[0]?.wh ?? db.state.warehouses[0];
  const whStock = db.state.inventory.filter((i) => i.warehouseId === bestWarehouse.id);

  const allocations: ProposedAllocation[] = reqItem.requiredSupplies.map((need) => {
    const matched = whStock.find((s) => s.category === need.category);
    const availableQty = matched?.quantity ?? 0;
    const allocatedQty = Math.min(need.quantity, availableQty);
    return {
      supplyId: matched?.id ?? '',
      name: matched?.name ?? need.category,
      category: need.category,
      requestedQty: need.quantity,
      availableQty,
      allocatedQty,
      sufficient: availableQty >= need.quantity,
    };
  });

  const shortages = allocations.filter((a) => !a.sufficient);
  const shortageWarning =
    shortages.length > 0
      ? `Shortfall at ${bestWarehouse.name}: ${shortages
          .map((s) => `${s.category} (need ${s.requestedQty}, avail ${s.availableQty})`)
          .join('; ')}.`
      : undefined;

  // Choose best available vehicle (prefer Available, nearest to warehouse)
  const vehiclesRanked = [...db.state.vehicles].sort((a, b) => {
    const aAvail = a.status === 'Available' ? 0 : 1;
    const bAvail = b.status === 'Available' ? 0 : 1;
    if (aAvail !== bAvail) return aAvail - bAvail;
    return (
      haversineKm(a.lat, a.lng, bestWarehouse.lat, bestWarehouse.lng) -
      haversineKm(b.lat, b.lng, bestWarehouse.lat, bestWarehouse.lng)
    );
  });
  const bestVehicle = vehiclesRanked[0];

  return {
    bestWarehouse,
    allocations,
    shortageWarning,
    bestVehicle,
  };
}

async function runMultiAgentWorkflow(reqItem: EmergencyRequest): Promise<{
  proposal: AgentWorkflowProposal;
  geminiError?: string;
}> {
  const { bestWarehouse, allocations, shortageWarning, bestVehicle } =
    buildDeterministicProposalBase(reqItem);
  const route = await fetchOsrmOrFallbackRoute(
    bestWarehouse.lat,
    bestWarehouse.lng,
    reqItem.lat,
    reqItem.lng
  );

  // Nearest disaster & weather zone for Weather Intelligence Agent
  const nearestDisaster = [...db.state.disasters].sort(
    (a, b) =>
      haversineKm(a.lat, a.lng, reqItem.lat, reqItem.lng) -
      haversineKm(b.lat, b.lng, reqItem.lat, reqItem.lng)
  )[0];
  const weatherLabel = nearestDisaster
    ? `${nearestDisaster.weather.alertLabel} (${nearestDisaster.weather.rainfallMm}mm rain, ${nearestDisaster.weather.windKmh} km/h wind)`
    : 'Regional monsoon advisory active';

  // Default structured values from real inventory/route/vehicle/weather data
  let weatherSummary = nearestDisaster
    ? `Zone "${nearestDisaster.title}" is ${nearestDisaster.severity} (${nearestDisaster.weather.floodRiskIndex} hazard risk).`
    : 'Elevated weather hazard risk detected in target corridor.';
  let recommendedUrgency: UrgencyLevel = reqItem.urgency;
  let scoreReason = `${reqItem.peopleAffected} people affected in ${reqItem.disasterType} zone (${reqItem.locationName}).`;
  let recommendedOrg = bestWarehouse.managerOrg;
  let emergencySummary = `Classified as ${reqItem.urgency} priority for ${reqItem.peopleAffected} affected people.`;
  let supplySummary = shortageWarning
    ? `${bestWarehouse.name} selected; ${shortageWarning}`
    : `All requested supplies available at ${bestWarehouse.name}.`;
  let routeSummary = `${route.routeType}: ${route.distanceKm} km, estimated ${route.etaMinutes} min.`;
  let deliverySummary = bestVehicle
    ? `Propose ${bestVehicle.code} (${bestVehicle.type}, driver ${bestVehicle.driverName}, status: ${bestVehicle.status}).`
    : 'No vehicle currently registered.';
  let poweredBy: 'Gemini AI' | 'Deterministic Logistics Fallback' = 'Deterministic Logistics Fallback';
  let geminiError: string | undefined;

  try {
    const ai = getGeminiClient();
    const prompt = `You are coordinating all 5 specialized emergency AI agents for RescueNet AI in Karnataka, India.
Analyze this live emergency request and logistics context, and produce concise, actionable summaries for each of the 5 agents.

1. WEATHER INTELLIGENCE CONTEXT:
- Nearest Disaster Zone: ${nearestDisaster ? `${nearestDisaster.title} (${nearestDisaster.severity})` : 'None'}
- Weather Telemetry: ${weatherLabel}

2. EMERGENCY REQUEST:
- ID: ${reqItem.id}
- Location: ${reqItem.locationName}
- Disaster Type: ${reqItem.disasterType}
- People Affected: ${reqItem.peopleAffected}
- Reported Urgency: ${reqItem.urgency}
- Description: ${reqItem.description}
- Required Supplies: ${JSON.stringify(reqItem.requiredSupplies)}

3. SELECTED WAREHOUSE & INVENTORY CHECK:
- Warehouse: ${bestWarehouse.name} (${bestWarehouse.city}), Managed by ${bestWarehouse.managerOrg}
- Allocations: ${JSON.stringify(allocations)}
- Shortage Warning: ${shortageWarning ?? 'None'}

4. ROUTE CALCULATION:
- Origin: ${bestWarehouse.name} -> Destination: ${reqItem.locationName}
- Distance: ${route.distanceKm} km, ETA: ${route.etaMinutes} mins
- Route Source: ${route.routeType} (${route.safetyNote})

5. PROPOSED VEHICLE:
- Vehicle: ${bestVehicle ? `${bestVehicle.code} (${bestVehicle.type}), Driver: ${bestVehicle.driverName}, Status: ${bestVehicle.status}, Capacity: ${bestVehicle.capacityKg}kg` : 'None available'}

Return JSON matching the schema. Keep each summary practical, 1-2 sentences, grounded strictly in the numbers above, and clearly remind responders to verify road safety when routes are unverified.`;

    const response = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              weatherAgentSummary: { type: Type.STRING },
              recommendedUrgency: { type: Type.STRING },
              scoreReason: { type: Type.STRING },
              recommendedOrg: { type: Type.STRING },
              emergencyAgentSummary: { type: Type.STRING },
              supplyAgentSummary: { type: Type.STRING },
              routeAgentSummary: { type: Type.STRING },
              deliveryAgentSummary: { type: Type.STRING },
            },
            required: [
              'weatherAgentSummary',
              'recommendedUrgency',
              'scoreReason',
              'recommendedOrg',
              'emergencyAgentSummary',
              'supplyAgentSummary',
              'routeAgentSummary',
              'deliveryAgentSummary',
            ],
          },
        },
      })
    );

    const parsed = parseGeminiJson<Partial<{
      weatherAgentSummary: string;
      recommendedUrgency: string;
      scoreReason: string;
      recommendedOrg: string;
      emergencyAgentSummary: string;
      supplyAgentSummary: string;
      routeAgentSummary: string;
      deliveryAgentSummary: string;
    }>>(response.text);

    if (parsed.weatherAgentSummary) weatherSummary = parsed.weatherAgentSummary;
    if (
      parsed.recommendedUrgency === 'Critical' ||
      parsed.recommendedUrgency === 'High' ||
      parsed.recommendedUrgency === 'Medium' ||
      parsed.recommendedUrgency === 'Low'
    ) {
      recommendedUrgency = parsed.recommendedUrgency;
    }
    if (parsed.scoreReason) scoreReason = parsed.scoreReason;
    if (parsed.recommendedOrg) recommendedOrg = parsed.recommendedOrg;
    if (parsed.emergencyAgentSummary) emergencySummary = parsed.emergencyAgentSummary;
    if (parsed.supplyAgentSummary) supplySummary = parsed.supplyAgentSummary;
    if (parsed.routeAgentSummary) routeSummary = parsed.routeAgentSummary;
    if (parsed.deliveryAgentSummary) deliverySummary = parsed.deliveryAgentSummary;
    poweredBy = 'Gemini AI';
  } catch (err) {
    geminiError = formatGeminiError(err).message;
  }

  const nowIso = new Date().toISOString();
  const execSource = poweredBy === 'Gemini AI' ? 'Live Gemini AI' : 'Deterministic Engine';
  const execDetail =
    poweredBy === 'Gemini AI'
      ? `Executed gemini-4-hydrogen for ${reqItem.id} using live state`
      : `Deterministic fallback (${geminiError || 'Gemini unavailable'})`;

  // Update all 5 live agent cards in shared state with honest provenance
  const updateAgent = (
    id: 'weather' | 'emergency' | 'supply' | 'route' | 'delivery',
    task: string,
    decision: string,
    rec: string
  ) => {
    const agent = db.state.agents.find((a) => a.id === id);
    if (agent) {
      agent.status = 'Active';
      agent.currentTask = task;
      agent.latestDecision = decision;
      agent.recommendation = rec;
      agent.executionSource = execSource;
      agent.executionDetail = execDetail;
      agent.timestamp = nowIso;
    }
  };

  updateAgent(
    'weather',
    `Assessing weather & flood hazard near ${reqItem.locationName}`,
    weatherSummary,
    `Monitor ${nearestDisaster?.region ?? reqItem.locationName} rainfall (${nearestDisaster?.weather.rainfallMm ?? 0}mm) during dispatch.`
  );
  updateAgent(
    'emergency',
    `Triaging ${reqItem.id} (${reqItem.locationName})`,
    emergencySummary,
    `Assign ${recommendedUrgency} priority and coordinate with ${recommendedOrg}.`
  );
  updateAgent(
    'supply',
    `Checking stock at ${bestWarehouse.name} for ${reqItem.id}`,
    supplySummary,
    shortageWarning ?? `Reserve allocations at ${bestWarehouse.name} pending Admin approval.`
  );
  updateAgent(
    'route',
    `Routing ${bestWarehouse.city} -> ${reqItem.locationName}`,
    routeSummary,
    route.safetyNote
  );
  updateAgent(
    'delivery',
    `Staging dispatch proposal for ${reqItem.id}`,
    deliverySummary,
    `Await Administrator approval before dispatching ${bestVehicle?.code ?? 'fleet unit'}.`
  );

  const proposal: AgentWorkflowProposal = {
    requestId: reqItem.id,
    weatherAssessment: {
      nearestDisaster: nearestDisaster?.title ?? reqItem.disasterType,
      weatherCondition: weatherLabel,
      agentSummary: weatherSummary,
    },
    urgencyAssessment: {
      level: recommendedUrgency,
      scoreReason,
      recommendedOrg,
      agentSummary: emergencySummary,
    },
    supplyCheck: {
      warehouseId: bestWarehouse.id,
      warehouseName: bestWarehouse.name,
      allocations,
      shortageWarning,
      agentSummary: supplySummary,
    },
    routePlan: {
      originName: bestWarehouse.name,
      destinationName: reqItem.locationName,
      distanceKm: route.distanceKm,
      etaMinutes: route.etaMinutes,
      routeType: route.routeType,
      safetyNote: route.safetyNote,
      coordinates: route.coordinates,
      agentSummary: routeSummary,
    },
    deliveryProposal: {
      vehicleId: bestVehicle?.id ?? '',
      vehicleCode: bestVehicle?.code ?? 'UNASSIGNED',
      driverName: bestVehicle?.driverName ?? 'Pending Assignment',
      vehicleType: bestVehicle?.type ?? 'Relief Vehicle',
      agentSummary: deliverySummary,
    },
    generatedAt: nowIso,
    poweredBy,
    approvalStatus: 'Pending Admin Approval',
  };

  return { proposal, geminiError };
}

// Auth middleware
interface AuthedRequest extends Request {
  currentUser?: StoredUserRecord;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const auth = req.headers.authorization;
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
  const userId = sessions.get(token);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  const user = db.userRecords.find((u) => u.id === userId && u.active);
  if (!user) {
    res.status(401).json({ error: 'Session expired or user inactive.' });
    return;
  }
  req.currentUser = user;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.currentUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!roles.includes(req.currentUser.role)) {
      res.status(403).json({
        error: `Access denied for role ${req.currentUser.role}. Required: ${roles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

// Simulated vehicle movement along assigned delivery routes (runs when simulatedVehicleMovement is enabled)
async function hydrateDemoVehicleRoutes() {
  for (const v of db.state.vehicles) {
    if (
      (v.status === 'On the way' || v.status === 'Assigned' || v.status === 'Delayed') &&
      typeof v.destinationLat === 'number' &&
      typeof v.destinationLng === 'number' &&
      (!v.routeCoordinates || v.routeCoordinates.length < 2)
    ) {
      const linkedReq = db.state.requests.find((r) => r.id === v.assignedRequestId);
      const sourceWh = db.state.warehouses.find((w) => w.id === linkedReq?.assignedWarehouseId) ?? db.state.warehouses[0];
      const route = await fetchOsrmOrFallbackRoute(v.lat, v.lng, v.destinationLat, v.destinationLng);
      v.routeCoordinates = route.coordinates;
      v.routeProgressIndex = 0;
      v.sourceWarehouseName = v.sourceWarehouseName || sourceWh?.name || 'Central Relief Hub';
      v.etaMinutes = v.etaMinutes ?? route.etaMinutes;
    }
  }
  saveDb(db);
}

setInterval(() => {
  if (!db.state.simulatedVehicleMovement) return;
  let moved = false;
  for (const v of db.state.vehicles) {
    if (
      (v.status === 'On the way' || v.status === 'Delayed' || v.status === 'Assigned') &&
      typeof v.destinationLat === 'number' &&
      typeof v.destinationLng === 'number'
    ) {
      // Transition newly Assigned vehicles into active transit in demo mode
      if (v.status === 'Assigned') {
        v.status = 'On the way';
        v.speedKmh = 42;
        if (v.assignedRequestId) {
          const r = db.state.requests.find((req) => req.id === v.assignedRequestId);
          if (r && r.status === 'Assigned') {
            r.status = 'In Transit';
            r.updatedAt = new Date().toISOString();
          }
        }
        moved = true;
      }

      if (v.routeCoordinates && v.routeCoordinates.length >= 2) {
        const totalPts = v.routeCoordinates.length;
        const currIdx = v.routeProgressIndex ?? 0;
        const stride = Math.max(1, Math.round(totalPts / (v.status === 'Delayed' ? 36 : 18)));
        const nextIdx = Math.min(totalPts - 1, currIdx + stride);
        const [nextLat, nextLng] = v.routeCoordinates[nextIdx];
        v.lat = Number(nextLat.toFixed(5));
        v.lng = Number(nextLng.toFixed(5));
        v.routeProgressIndex = nextIdx;
        const pct = Math.round((nextIdx / (totalPts - 1)) * 100);
        const initialEta = Math.max(10, v.etaMinutes ?? 24);
        v.etaMinutes = nextIdx >= totalPts - 1 ? 0 : Math.max(2, Math.round(initialEta * (1 - nextIdx / totalPts)));
        v.currentLocationName =
          nextIdx >= totalPts - 1
            ? v.destinationName || 'Destination Reached'
            : `En route to ${v.destinationName || 'destination'} (${pct}%)`;
        v.lastUpdated = new Date().toISOString();
        moved = true;

        if (nextIdx >= totalPts - 1) {
          v.status = 'Delivered';
          v.speedKmh = 0;
          v.loadKg = 0;
          v.etaMinutes = 0;
          if (v.assignedRequestId) {
            const linkedReq = db.state.requests.find((r) => r.id === v.assignedRequestId);
            if (linkedReq && linkedReq.status !== 'Delivered') {
              linkedReq.status = 'Delivered';
              linkedReq.deliveredAt = new Date().toISOString();
              linkedReq.responseTimeMinutes = Math.max(
                15,
                Math.round((Date.now() - new Date(linkedReq.createdAt).getTime()) / 60000)
              );
              linkedReq.updatedAt = new Date().toISOString();
              addNotification({
                type: 'delivery_success',
                title: `Delivery Completed: ${linkedReq.locationName}`,
                message: `${v.code} (${v.driverName}) arrived and completed relief delivery for ${linkedReq.id}.`,
                relatedId: linkedReq.id,
              });
              addActivity(
                'Delivery Coordination Agent',
                `Completed simulated delivery for ${linkedReq.id}`,
                'delivery',
                `${v.code} arrived at ${linkedReq.locationName}.`
              );
            }
          }
        }
      } else {
        const dLat = v.destinationLat - v.lat;
        const dLng = v.destinationLng - v.lng;
        const dist = Math.hypot(dLat, dLng);
        if (dist > 0.002) {
          const step = v.status === 'Delayed' ? 0.08 : 0.14;
          v.lat = Number((v.lat + dLat * step).toFixed(5));
          v.lng = Number((v.lng + dLng * step).toFixed(5));
          v.etaMinutes = Math.max(3, Math.round((v.etaMinutes ?? 18) * 0.88));
          v.lastUpdated = new Date().toISOString();
          moved = true;
        }
      }
    }
  }
  if (moved) {
    saveDb(db);
  }
}, 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Auth routes
  app.post('/api/auth/login', (req, res) => {
    const { email, password, demoRole } = req.body as {
      email?: string;
      password?: string;
      demoRole?: UserRole;
    };

    let user: StoredUserRecord | undefined;
    if (demoRole) {
      user = db.userRecords.find((u) => u.role === demoRole && u.active);
    } else if (email && password) {
      user = db.userRecords.find(
        (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.password === password
      );
    }

    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'Account is deactivated. Contact an administrator.' });
      return;
    }

    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, role, organization, assignedRegion } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      role?: UserRole;
      organization?: string;
      assignedRegion?: string;
    };

    if (!name?.trim() || !email?.trim() || !password?.trim()) {
      res.status(400).json({ error: 'Name, email, and password are required.' });
      return;
    }
    const exists = db.userRecords.some(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase()
    );
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const safeRole: UserRole =
      role === 'ADMIN' || role === 'RELIEF_ORGANIZATION' || role === 'VOLUNTEER'
        ? role
        : 'VOLUNTEER';

    const newUser: StoredUserRecord = {
      id: `usr-${Date.now()}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      role: safeRole,
      organization: organization?.trim() || 'Independent Relief Team',
      assignedRegion: assignedRegion?.trim() || 'Karnataka Field Sector',
      active: true,
      createdAt: new Date().toISOString(),
      isDemo: false,
    };

    db.userRecords.push(newUser);
    syncUsersToState();
    saveDb(db);

    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, newUser.id);
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.currentUser!) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  // Full state read
  app.get('/api/state', requireAuth, (_req, res) => {
    syncUsersToState();
    res.json(db.state);
  });

  // Toggle simulated vehicle movement
  app.post('/api/settings/simulation', requireAuth, (req: AuthedRequest, res) => {
    const { enabled } = req.body as { enabled: boolean };
    db.state.simulatedVehicleMovement = Boolean(enabled);
    saveDb(db);
    res.json({ simulatedVehicleMovement: db.state.simulatedVehicleMovement });
  });

  // Reset demo data (Admin only)
  app.post('/api/settings/reset-demo', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    db = createInitialDb();
    saveDb(db);
    addActivity(req.currentUser!.name, 'Reset demo scenario data', 'disaster', 'Restored initial Karnataka disaster demo dataset.');
    saveDb(db);
    res.json(db.state);
  });

  // Users management (Admin)
  app.patch('/api/users/:id', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const target = db.userRecords.find((u) => u.id === id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { role, active, assignedRegion } = req.body as Partial<UserAccount>;
    if (role) target.role = role;
    if (typeof active === 'boolean') target.active = active;
    if (assignedRegion) target.assignedRegion = assignedRegion;
    syncUsersToState();
    saveDb(db);
    res.json({ user: sanitizeUser(target) });
  });

  // Disasters & Weather
  app.post('/api/disasters', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<Disaster>;
    if (!body.title?.trim() || !body.region?.trim()) {
      res.status(400).json({ error: 'Disaster title and region are required.' });
      return;
    }
    const newDis: Disaster = {
      id: `dis-${Date.now()}`,
      title: body.title.trim(),
      type: body.type ?? 'Flood',
      region: body.region.trim(),
      lat: Number(body.lat) || 12.9716,
      lng: Number(body.lng) || 77.5946,
      radiusMeters: Number(body.radiusMeters) || 4000,
      severity: body.severity ?? 'High',
      peopleAffected: Number(body.peopleAffected) || 100,
      status: body.status ?? 'Active',
      description: body.description?.trim() || 'Field incident reported via command center.',
      reportedAt: new Date().toISOString(),
      weather: body.weather ?? {
        tempC: 24,
        rainfallMm: 52,
        windKmh: 38,
        humidityPct: 88,
        alertLabel: 'Simulated Regional Advisory',
        floodRiskIndex: body.severity === 'Critical' ? 'Severe' : 'High',
        source: 'Simulated Demo Weather',
        updatedAt: new Date().toISOString(),
      },
      isDemo: false,
    };
    db.state.disasters.unshift(newDis);
    addNotification({
      type: 'weather_alert',
      title: `New Disaster Report: ${newDis.title}`,
      message: `${newDis.severity} ${newDis.type} reported in ${newDis.region} (${newDis.peopleAffected} affected).`,
      relatedId: newDis.id,
    });
    addActivity(req.currentUser!.name, `Added disaster report: ${newDis.title}`, 'disaster', newDis.region);
    saveDb(db);
    res.status(201).json(newDis);
  });

  app.patch('/api/disasters/:id', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    const item = db.state.disasters.find((d) => d.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Disaster not found.' });
      return;
    }
    const updates = req.body as Partial<Disaster>;
    Object.assign(item, updates);
    addActivity(req.currentUser!.name, `Updated disaster ${item.title}`, 'disaster', `Severity: ${item.severity}, Status: ${item.status}`);
    saveDb(db);
    res.json(item);
  });

  // Live Open-Meteo weather refresh (clearly distinguishes live API vs simulated weather)
  app.post('/api/disasters/:id/refresh-weather', requireAuth, async (req: AuthedRequest, res) => {
    const disaster = db.state.disasters.find((d) => d.id === req.params.id);
    if (!disaster) {
      res.status(404).json({ error: 'Disaster not found.' });
      return;
    }
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${disaster.lat}&longitude=${disaster.lng}&current=temperature_2m,relative_humidity_2m,rain,wind_speed_10m`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        current?: {
          temperature_2m: number;
          relative_humidity_2m: number;
          rain: number;
          wind_speed_10m: number;
        };
      };
      if (!data.current) throw new Error('Missing current weather payload');
      const rain = data.current.rain ?? 0;
      const wind = data.current.wind_speed_10m ?? 0;
      const floodRiskIndex =
        rain > 30 || wind > 65 ? 'Severe' : rain > 12 || wind > 40 ? 'High' : rain > 2 ? 'Moderate' : 'Low';
      disaster.weather = {
        tempC: Number(data.current.temperature_2m.toFixed(1)),
        rainfallMm: Number(rain.toFixed(1)),
        windKmh: Number(wind.toFixed(1)),
        humidityPct: Math.round(data.current.relative_humidity_2m),
        alertLabel:
          floodRiskIndex === 'Severe'
            ? 'Live Open-Meteo Severe Weather Conditions'
            : floodRiskIndex === 'High'
            ? 'Live Open-Meteo Elevated Rain/Wind Advisory'
            : 'Live Open-Meteo Nominal Telemetry',
        floodRiskIndex,
        source: 'Open-Meteo Live API',
        updatedAt: new Date().toISOString(),
      };
      addActivity(
        req.currentUser!.name,
        `Refreshed live weather for ${disaster.region}`,
        'disaster',
        `Open-Meteo Live: ${disaster.weather.tempC}°C, ${disaster.weather.rainfallMm}mm rain, ${disaster.weather.windKmh} km/h wind.`
      );
      saveDb(db);
      res.json(disaster);
    } catch (err) {
      res.status(502).json({
        error: `Could not reach Open-Meteo Live Weather API (${err instanceof Error ? err.message : 'network error'}). Existing weather feed retained.`,
      });
    }
  });

  // Inventory CRUD
  app.post(
    '/api/inventory',
    requireAuth,
    requireRoles('ADMIN', 'RELIEF_ORGANIZATION'),
    (req: AuthedRequest, res) => {
      const body = req.body as Partial<SupplyItem>;
      const wh = db.state.warehouses.find((w) => w.id === body.warehouseId);
      if (!body.name?.trim() || !body.category || !wh) {
        res.status(400).json({ error: 'Name, category, and valid warehouse are required.' });
        return;
      }
      const newItem: SupplyItem = {
        id: `inv-${Date.now()}`,
        name: body.name.trim(),
        category: body.category,
        quantity: Math.max(0, Number(body.quantity) || 0),
        unit: body.unit?.trim() || 'units',
        minThreshold: Math.max(1, Number(body.minThreshold) || 40),
        warehouseId: wh.id,
        warehouseName: wh.name,
        lastUpdated: new Date().toISOString(),
        isDemo: false,
      };
      db.state.inventory.unshift(newItem);
      checkLowStockNotifications(newItem);
      addActivity(
        req.currentUser!.name,
        `Added inventory: ${newItem.name}`,
        'inventory',
        `${newItem.quantity} ${newItem.unit} at ${wh.name}`
      );
      saveDb(db);
      res.status(201).json(newItem);
    }
  );

  app.patch(
    '/api/inventory/:id',
    requireAuth,
    requireRoles('ADMIN', 'RELIEF_ORGANIZATION'),
    (req: AuthedRequest, res) => {
      const item = db.state.inventory.find((i) => i.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Inventory item not found.' });
        return;
      }
      const body = req.body as Partial<SupplyItem>;
      if (body.name !== undefined) item.name = body.name.trim();
      if (body.category !== undefined) item.category = body.category;
      if (body.quantity !== undefined) item.quantity = Math.max(0, Number(body.quantity));
      if (body.unit !== undefined) item.unit = body.unit.trim();
      if (body.minThreshold !== undefined) item.minThreshold = Math.max(1, Number(body.minThreshold));
      if (body.warehouseId !== undefined) {
        const wh = db.state.warehouses.find((w) => w.id === body.warehouseId);
        if (wh) {
          item.warehouseId = wh.id;
          item.warehouseName = wh.name;
        }
      }
      item.lastUpdated = new Date().toISOString();
      checkLowStockNotifications(item);
      addActivity(
        req.currentUser!.name,
        `Updated inventory: ${item.name}`,
        'inventory',
        `New stock: ${item.quantity} ${item.unit} at ${item.warehouseName}`
      );
      saveDb(db);
      res.json(item);
    }
  );

  app.delete(
    '/api/inventory/:id',
    requireAuth,
    requireRoles('ADMIN', 'RELIEF_ORGANIZATION'),
    (req: AuthedRequest, res) => {
      const idx = db.state.inventory.findIndex((i) => i.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Inventory item not found.' });
        return;
      }
      const [removed] = db.state.inventory.splice(idx, 1);
      addActivity(
        req.currentUser!.name,
        `Removed supply item: ${removed.name}`,
        'inventory',
        `Deleted from ${removed.warehouseName}`
      );
      saveDb(db);
      res.json({ ok: true });
    }
  );

  // Vehicles CRUD & Status
  app.post('/api/vehicles', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<Vehicle>;
    if (!body.code?.trim() || !body.driverName?.trim()) {
      res.status(400).json({ error: 'Vehicle code and driver name are required.' });
      return;
    }
    const v: Vehicle = {
      id: `veh-${Date.now()}`,
      code: body.code.trim().toUpperCase(),
      type: body.type?.trim() || '4x4 Relief Truck',
      driverName: body.driverName.trim(),
      driverContact: body.driverContact?.trim() || '+91-98000-00000',
      currentLocationName: body.currentLocationName?.trim() || 'Bengaluru Central Relief Warehouse',
      lat: Number(body.lat) || 13.0285,
      lng: Number(body.lng) || 77.5409,
      capacityKg: Number(body.capacityKg) || 2500,
      loadKg: Number(body.loadKg) || 0,
      status: body.status ?? 'Available',
      speedKmh: 0,
      lastUpdated: new Date().toISOString(),
      isDemo: false,
    };
    db.state.vehicles.unshift(v);
    addActivity(req.currentUser!.name, `Registered vehicle ${v.code}`, 'dispatch', `${v.type} driven by ${v.driverName}`);
    saveDb(db);
    res.status(201).json(v);
  });

  app.patch('/api/vehicles/:id', requireAuth, (req: AuthedRequest, res) => {
    const v = db.state.vehicles.find((veh) => veh.id === req.params.id);
    if (!v) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    const body = req.body as Partial<Vehicle>;
    const prevStatus = v.status;

    if (req.currentUser!.role === 'VOLUNTEER') {
      // Volunteers can update delivery status and current location
      if (body.status) v.status = body.status;
      if (body.currentLocationName) v.currentLocationName = body.currentLocationName;
    } else {
      Object.assign(v, body);
    }
    v.lastUpdated = new Date().toISOString();

    // Sync linked emergency request status
    if (v.assignedRequestId && body.status) {
      const linkedReq = db.state.requests.find((r) => r.id === v.assignedRequestId);
      if (linkedReq) {
        if (body.status === 'On the way' || body.status === 'Delayed') {
          linkedReq.status = 'In Transit';
          v.speedKmh = body.status === 'Delayed' ? 15 : 42;
        } else if (body.status === 'Delivered') {
          linkedReq.status = 'Delivered';
          linkedReq.deliveredAt = new Date().toISOString();
          linkedReq.responseTimeMinutes = Math.max(
            15,
            Math.round((Date.now() - new Date(linkedReq.createdAt).getTime()) / 60000)
          );
          if (typeof v.destinationLat === 'number' && typeof v.destinationLng === 'number') {
            v.lat = v.destinationLat;
            v.lng = v.destinationLng;
            v.currentLocationName = v.destinationName || linkedReq.locationName;
          }
          v.loadKg = 0;
          v.speedKmh = 0;
          addNotification({
            type: 'delivery_success',
            title: `Delivery Completed: ${linkedReq.locationName}`,
            message: `${v.code} (${v.driverName}) confirmed delivery for request ${linkedReq.id}.`,
            relatedId: linkedReq.id,
          });
        }
        linkedReq.updatedAt = new Date().toISOString();
      }
    }

    if (body.status === 'Delayed' && prevStatus !== 'Delayed') {
      addNotification({
        type: 'vehicle_delay',
        title: `Vehicle Delay Alert: ${v.code}`,
        message: `${v.code} reported delayed en route to ${v.destinationName || 'destination'}.`,
        relatedId: v.id,
      });
    }

    addActivity(
      req.currentUser!.name,
      `Updated vehicle ${v.code} status to ${v.status}`,
      'delivery',
      v.destinationName ? `Destination: ${v.destinationName}` : v.currentLocationName
    );
    saveDb(db);
    res.json({ vehicle: v, state: db.state });
  });

  // Emergency Requests + Coordinated 4-Agent AI Workflow
  app.post('/api/requests', requireAuth, async (req: AuthedRequest, res) => {
    const body = req.body as Partial<EmergencyRequest>;
    if (
      !body.requesterName?.trim() ||
      !body.contactNumber?.trim() ||
      !body.locationName?.trim() ||
      !body.requiredSupplies?.length
    ) {
      res.status(400).json({
        error: 'Requester name, contact number, location, and at least one required supply item are required.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const newReq: EmergencyRequest = {
      id: `req-${Date.now().toString().slice(-5)}`,
      requesterName: body.requesterName.trim(),
      contactNumber: body.contactNumber.trim(),
      locationName: body.locationName.trim(),
      lat: Number(body.lat) || 12.9352,
      lng: Number(body.lng) || 77.6245,
      disasterType: body.disasterType ?? 'Flood',
      peopleAffected: Math.max(1, Number(body.peopleAffected) || 25),
      requiredSupplies: body.requiredSupplies,
      description: body.description?.trim() || 'Emergency relief request submitted.',
      urgency: body.urgency ?? 'High',
      status: 'Under Review',
      createdAt: nowIso,
      updatedAt: nowIso,
      isDemo: false,
    };

    const { proposal, geminiError } = await runMultiAgentWorkflow(newReq);
    newReq.workflowProposal = proposal;
    newReq.urgency = proposal.urgencyAssessment.level;

    db.state.requests.unshift(newReq);

    if (newReq.urgency === 'Critical') {
      addNotification({
        type: 'critical_request',
        title: `Critical Emergency Request: ${newReq.locationName}`,
        message: `${newReq.peopleAffected} people affected (${newReq.disasterType}). AI agents prepared dispatch plan awaiting Admin approval.`,
        relatedId: newReq.id,
      });
    } else {
      addNotification({
        type: 'pending_approval',
        title: `New Request Awaiting Approval: ${newReq.id}`,
        message: `${newReq.locationName} (${newReq.urgency}) queued for Administrator dispatch approval.`,
        relatedId: newReq.id,
      });
    }

    addActivity(
      req.currentUser!.name,
      `Submitted emergency request ${newReq.id}`,
      'ai_agent',
      `4-Agent workflow proposed ${proposal.supplyCheck.warehouseName} + ${proposal.deliveryProposal.vehicleCode} (${proposal.poweredBy}).`
    );

    saveDb(db);
    res.status(201).json({ request: newReq, geminiError, state: db.state });
  });

  // Re-run multi-agent workflow on any existing request
  app.post('/api/requests/:id/run-agents', requireAuth, async (req: AuthedRequest, res) => {
    const reqItem = db.state.requests.find((r) => r.id === req.params.id);
    if (!reqItem) {
      res.status(404).json({ error: 'Emergency request not found.' });
      return;
    }
    const { proposal, geminiError } = await runMultiAgentWorkflow(reqItem);
    reqItem.workflowProposal = proposal;
    reqItem.updatedAt = new Date().toISOString();
    addActivity(
      req.currentUser!.name,
      `Ran AI Agent Coordination for ${reqItem.id}`,
      'ai_agent',
      `Proposed ${proposal.supplyCheck.warehouseName} via ${proposal.deliveryProposal.vehicleCode}`
    );
    saveDb(db);
    res.json({ request: reqItem, geminiError, state: db.state });
  });

  // Administrator Approval & Dispatch (deducts inventory + assigns vehicle + updates request)
  app.post(
    '/api/requests/:id/approve-dispatch',
    requireAuth,
    requireRoles('ADMIN', 'RELIEF_ORGANIZATION'),
    async (req: AuthedRequest, res) => {
      const reqItem = db.state.requests.find((r) => r.id === req.params.id);
      if (!reqItem) {
        res.status(404).json({ error: 'Request not found.' });
        return;
      }
      // Enforce Administrator approval before dispatching real-world resources if request is not yet Approved
      if (
        req.currentUser!.role !== 'ADMIN' &&
        reqItem.status !== 'Approved' &&
        reqItem.workflowProposal?.approvalStatus !== 'Approved & Dispatched'
      ) {
        res.status(403).json({
          error: 'Administrator approval is required before dispatching real-world supplies and vehicles.',
        });
        return;
      }

      const { warehouseId, vehicleId } = req.body as {
        warehouseId?: string;
        vehicleId?: string;
      };

      const targetWhId =
        warehouseId || reqItem.workflowProposal?.supplyCheck.warehouseId || db.state.warehouses[0].id;
      const targetWh = db.state.warehouses.find((w) => w.id === targetWhId) ?? db.state.warehouses[0];

      const targetVehId =
        vehicleId ||
        reqItem.workflowProposal?.deliveryProposal.vehicleId ||
        db.state.vehicles.find((v) => v.status === 'Available')?.id;
      const targetVeh = db.state.vehicles.find((v) => v.id === targetVehId);

      // Deduct available inventory from selected warehouse
      const deductedSummary: string[] = [];
      for (const need of reqItem.requiredSupplies) {
        const inv = db.state.inventory.find(
          (i) => i.warehouseId === targetWh.id && i.category === need.category
        );
        if (inv && inv.quantity > 0) {
          const deduct = Math.min(inv.quantity, need.quantity);
          inv.quantity -= deduct;
          inv.lastUpdated = new Date().toISOString();
          deductedSummary.push(`${deduct} ${inv.unit} ${inv.category}`);
          checkLowStockNotifications(inv);
        }
      }

      reqItem.assignedWarehouseId = targetWh.id;
      reqItem.assignedOrg = targetWh.managerOrg;
      reqItem.updatedAt = new Date().toISOString();

      if (targetVeh) {
        const route = await fetchOsrmOrFallbackRoute(
          targetWh.lat,
          targetWh.lng,
          reqItem.lat,
          reqItem.lng
        );
        reqItem.assignedVehicleId = targetVeh.id;
        reqItem.status = 'In Transit';
        targetVeh.status = 'On the way';
        targetVeh.assignedRequestId = reqItem.id;
        targetVeh.sourceWarehouseName = targetWh.name;
        targetVeh.currentLocationName = `Departed ${targetWh.name}`;
        targetVeh.lat = targetWh.lat;
        targetVeh.lng = targetWh.lng;
        targetVeh.destinationName = reqItem.locationName;
        targetVeh.destinationLat = reqItem.lat;
        targetVeh.destinationLng = reqItem.lng;
        targetVeh.routeCoordinates = route.coordinates;
        targetVeh.routeProgressIndex = 0;
        targetVeh.etaMinutes = route.etaMinutes;
        targetVeh.speedKmh = 42;
        targetVeh.loadKg = Math.min(targetVeh.capacityKg, Math.max(450, reqItem.peopleAffected * 4));
        targetVeh.lastUpdated = new Date().toISOString();
      } else {
        reqItem.status = 'Approved';
      }

      if (reqItem.workflowProposal) {
        reqItem.workflowProposal.approvalStatus = 'Approved & Dispatched';
      }

      const delivAgent = db.state.agents.find((a) => a.id === 'delivery');
      if (delivAgent) {
        delivAgent.status = 'Active';
        delivAgent.latestDecision = `Dispatched ${targetVeh?.code ?? 'team'} from ${targetWh.name} to ${reqItem.locationName}.`;
        delivAgent.timestamp = new Date().toISOString();
      }

      addActivity(
        req.currentUser!.name,
        `Approved & dispatched ${reqItem.id}`,
        'dispatch',
        `Allocated ${deductedSummary.join(', ') || 'available stock'} via ${targetVeh?.code ?? 'pending vehicle'}.`
      );

      saveDb(db);
      res.json({ request: reqItem, deductedSummary, state: db.state });
    }
  );

  // AI Route Optimization Recommendation (nearest warehouse + suitable vehicle + route)
  app.post('/api/ai/recommend-route', requireAuth, async (req, res) => {
    const { requestId } = req.body as { requestId?: string };
    const reqItem = db.state.requests.find((r) => r.id === requestId);
    if (!reqItem) {
      res.status(404).json({ error: 'Emergency request not found.' });
      return;
    }

    const { bestWarehouse, allocations, shortageWarning, bestVehicle } =
      buildDeterministicProposalBase(reqItem);
    const route = await fetchOsrmOrFallbackRoute(
      bestWarehouse.lat,
      bestWarehouse.lng,
      reqItem.lat,
      reqItem.lng
    );

    const distKm = Number(
      haversineKm(bestWarehouse.lat, bestWarehouse.lng, reqItem.lat, reqItem.lng).toFixed(1)
    );

    res.json({
      requestId: reqItem.id,
      recommendedWarehouse: bestWarehouse,
      recommendedVehicle: bestVehicle ?? null,
      allocations,
      shortageWarning,
      straightLineKm: distKm,
      route,
      reason: `Nearest hub with matching relief stock is ${bestWarehouse.name} (${distKm} km direct). ${
        bestVehicle
          ? `Recommended vehicle ${bestVehicle.code} (${bestVehicle.type}, status: ${bestVehicle.status}, capacity ${bestVehicle.capacityKg} kg).`
          : 'No vehicle registered.'
      }`,
    });
  });

  // One-Click Demonstration Workflow: "Run Emergency Simulation"
  const SIM_SCENARIOS = [
    {
      requesterName: 'Dr. Kavya Menon (Field Triage Lead)',
      contactNumber: '+91-98450-90123',
      locationName: 'Whitefield ITPL Flood Shelter, Bengaluru',
      lat: 12.9855,
      lng: 77.7366,
      disasterType: 'Flood' as const,
      peopleAffected: 185,
      urgency: 'Critical' as const,
      description:
        'Simulated Emergency Drill: Flash flooding cut off road access near ITPL Whitefield; 185 evacuees need clean drinking water, food packets, and first-aid kits immediately.',
      requiredSupplies: [
        { category: 'Drinking water' as const, quantity: 45 },
        { category: 'Food packets' as const, quantity: 35 },
        { category: 'First-aid kits' as const, quantity: 15 },
      ],
    },
    {
      requesterName: 'Inspector Vikram Hegde',
      contactNumber: '+91-99002-77410',
      locationName: 'Hebbal Flyover Relief Camp, Bengaluru',
      lat: 13.0358,
      lng: 77.597,
      disasterType: 'Flood' as const,
      peopleAffected: 220,
      urgency: 'Critical' as const,
      description:
        'Simulated Emergency Drill: Storm drain surge submerged low-lying transit shelters near Hebbal; 220 commuters & families require water, blankets, and medicine kits.',
      requiredSupplies: [
        { category: 'Drinking water' as const, quantity: 50 },
        { category: 'Blankets' as const, quantity: 20 },
        { category: 'Medicines' as const, quantity: 20 },
      ],
    },
  ];
  let simCursor = 0;

  app.post('/api/simulation/run', requireAuth, async (req: AuthedRequest, res) => {
    const scenario = SIM_SCENARIOS[simCursor % SIM_SCENARIOS.length];
    simCursor += 1;

    const nowIso = new Date().toISOString();
    const simReq: EmergencyRequest = {
      id: `sim-${Date.now().toString().slice(-4)}`,
      requesterName: scenario.requesterName,
      contactNumber: scenario.contactNumber,
      locationName: scenario.locationName,
      lat: scenario.lat,
      lng: scenario.lng,
      disasterType: scenario.disasterType,
      peopleAffected: scenario.peopleAffected,
      requiredSupplies: scenario.requiredSupplies,
      description: scenario.description,
      urgency: scenario.urgency,
      status: 'Under Review',
      createdAt: nowIso,
      updatedAt: nowIso,
      isDemo: true,
    };

    const { proposal, geminiError } = await runMultiAgentWorkflow(simReq);
    simReq.workflowProposal = proposal;
    simReq.urgency = 'Critical';

    db.state.requests.unshift(simReq);
    addNotification({
      type: 'critical_request',
      title: `Simulation Critical Request: ${simReq.locationName}`,
      message: `${simReq.peopleAffected} affected. All 5 AI agents generated a coordinated response plan awaiting Admin dispatch approval.`,
      relatedId: simReq.id,
    });
    addActivity(
      req.currentUser!.name,
      `Ran Emergency Simulation (${simReq.id})`,
      'ai_agent',
      `5 AI Agents proposed ${proposal.supplyCheck.warehouseName} + ${proposal.deliveryProposal.vehicleCode} (${proposal.poweredBy}).`
    );

    saveDb(db);
    res.status(201).json({ request: simReq, geminiError, state: db.state });
  });

  app.patch('/api/requests/:id/status', requireAuth, (req: AuthedRequest, res) => {
    const reqItem = db.state.requests.find((r) => r.id === req.params.id);
    if (!reqItem) {
      res.status(404).json({ error: 'Request not found.' });
      return;
    }
    const { status } = req.body as { status: EmergencyRequest['status'] };
    if (
      req.currentUser!.role === 'VOLUNTEER' &&
      status !== 'In Transit' &&
      status !== 'Delivered'
    ) {
      res.status(403).json({ error: 'Volunteers can only update transit or delivery status.' });
      return;
    }
    reqItem.status = status;
    reqItem.updatedAt = new Date().toISOString();
    if (status === 'Delivered') {
      reqItem.deliveredAt = new Date().toISOString();
      reqItem.responseTimeMinutes = Math.max(
        15,
        Math.round((Date.now() - new Date(reqItem.createdAt).getTime()) / 60000)
      );
      if (reqItem.assignedVehicleId) {
        const veh = db.state.vehicles.find((v) => v.id === reqItem.assignedVehicleId);
        if (veh) {
          veh.status = 'Delivered';
          veh.loadKg = 0;
          veh.speedKmh = 0;
          veh.lastUpdated = new Date().toISOString();
        }
      }
      addNotification({
        type: 'delivery_success',
        title: `Request Delivered: ${reqItem.locationName}`,
        message: `Emergency request ${reqItem.id} marked as Delivered.`,
        relatedId: reqItem.id,
      });
    }
    addActivity(req.currentUser!.name, `Updated ${reqItem.id} status to ${status}`, 'delivery', reqItem.locationName);
    saveDb(db);
    res.json({ request: reqItem, state: db.state });
  });

  // Notifications mark read
  app.post('/api/notifications/read', requireAuth, (req, res) => {
    const { id } = req.body as { id?: string };
    if (id) {
      const n = db.state.notifications.find((item) => item.id === id);
      if (n) n.read = true;
    } else {
      for (const n of db.state.notifications) n.read = true;
    }
    saveDb(db);
    res.json({ notifications: db.state.notifications });
  });

  // OSRM Live Route Lookup Endpoint
  app.get('/api/route', requireAuth, async (req, res) => {
    const fromLat = Number(req.query.fromLat);
    const fromLng = Number(req.query.fromLng);
    const toLat = Number(req.query.toLat);
    const toLng = Number(req.query.toLng);
    if ([fromLat, fromLng, toLat, toLng].some((n) => Number.isNaN(n))) {
      res.status(400).json({ error: 'Valid numeric coordinates required.' });
      return;
    }
    const route = await fetchOsrmOrFallbackRoute(fromLat, fromLng, toLat, toLng);
    res.json(route);
  });

  // Gemini AI: Disaster & Weather Intelligence Analysis
  app.post('/api/ai/weather-risk', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ai = getGeminiClient();
      const prompt = `You are the Weather Intelligence Agent for RescueNet AI.
Analyze the current disaster zones and weather telemetry below and provide:
1) A concise overall regional risk summary
2) Specific high-risk flood/landslide/cyclone warnings
3) Pre-positioning supply recommendations for Bengaluru, Mysuru, and Mangaluru warehouses.

CURRENT DISASTERS & WEATHER:
${JSON.stringify(
  db.state.disasters.map((d) => ({
    title: d.title,
    region: d.region,
    type: d.type,
    severity: d.severity,
    peopleAffected: d.peopleAffected,
    weather: d.weather,
  }))
)}

AVAILABLE WAREHOUSES & LOW STOCKS:
${JSON.stringify(
  db.state.inventory.map((i) => ({
    name: i.name,
    category: i.category,
    qty: i.quantity,
    minThreshold: i.minThreshold,
    warehouse: i.warehouseName,
  }))
)}

Keep the response crisp, structured with clear bullet points, and explicitly note whether underlying weather readings are Simulated Demo Weather or Open-Meteo Live API.`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
        })
      );

      const summaryText = response.text ?? '';
      const weatherAgent = db.state.agents.find((a) => a.id === 'weather');
      if (weatherAgent && summaryText) {
        weatherAgent.status = 'Active';
        weatherAgent.currentTask = `Analyzed ${db.state.disasters.length} regional hazard zones via Gemini AI`;
        weatherAgent.latestDecision = summaryText.split('\n')[0].slice(0, 180);
        weatherAgent.recommendation = `Review regional advisories across ${db.state.disasters.map((d) => d.region).join(', ')}.`;
        weatherAgent.executionSource = 'Live Gemini AI';
        weatherAgent.executionDetail = 'Executed gemini-4-hydrogen against disaster & inventory telemetry.';
        weatherAgent.timestamp = new Date().toISOString();
        saveDb(db);
      }
      res.json({ analysis: summaryText, agents: db.state.agents });
    } catch (err) {
      const formatted = formatGeminiError(err);
      const weatherAgent = db.state.agents.find((a) => a.id === 'weather');
      if (weatherAgent) {
        weatherAgent.status = 'Error';
        weatherAgent.executionSource = 'Failed';
        weatherAgent.executionDetail = formatted.message;
        weatherAgent.timestamp = new Date().toISOString();
        saveDb(db);
      }
      res.status(formatted.status).json({ error: formatted.message, agents: db.state.agents });
    }
  });

  // Gemini AI: Full 5-Agent Logistics Sweep (Weather, Emergency, Supply, Route, Delivery)
  app.post('/api/ai/optimize-fleet', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ai = getGeminiClient();
      const openRequests = db.state.requests.filter((r) => r.status !== 'Delivered');
      const prompt = `You are orchestrating ALL FIVE specialized emergency AI agents for RescueNet AI using live shared application data.
Produce concrete, data-grounded updates for ALL 5 agents (Weather Intelligence, Emergency Request, Supply Management, Route Optimization, Delivery Coordination).

DISASTERS & WEATHER TELEMETRY:
${JSON.stringify(
  db.state.disasters.map((d) => ({
    id: d.id,
    title: d.title,
    region: d.region,
    severity: d.severity,
    peopleAffected: d.peopleAffected,
    weather: d.weather,
  }))
)}

WAREHOUSES:
${JSON.stringify(db.state.warehouses.map((w) => ({ id: w.id, name: w.name, city: w.city, org: w.managerOrg })))}

INVENTORY:
${JSON.stringify(db.state.inventory.map((i) => ({ id: i.id, name: i.name, category: i.category, qty: i.quantity, min: i.minThreshold, warehouse: i.warehouseName })))}

VEHICLES:
${JSON.stringify(db.state.vehicles.map((v) => ({ code: v.code, type: v.type, status: v.status, location: v.currentLocationName, destination: v.destinationName, capacityKg: v.capacityKg })))}

OPEN REQUESTS:
${JSON.stringify(openRequests.map((r) => ({ id: r.id, location: r.locationName, disasterType: r.disasterType, urgency: r.urgency, status: r.status, peopleAffected: r.peopleAffected, needs: r.requiredSupplies })))}

Return strict JSON with non-empty task, decision, and recommendation fields for all 5 agents grounded strictly in the IDs, names, and numbers above.`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                weatherTask: { type: Type.STRING },
                weatherDecision: { type: Type.STRING },
                weatherRecommendation: { type: Type.STRING },
                emergencyTask: { type: Type.STRING },
                emergencyDecision: { type: Type.STRING },
                emergencyRecommendation: { type: Type.STRING },
                supplyTask: { type: Type.STRING },
                supplyDecision: { type: Type.STRING },
                supplyRecommendation: { type: Type.STRING },
                routeTask: { type: Type.STRING },
                routeDecision: { type: Type.STRING },
                routeRecommendation: { type: Type.STRING },
                deliveryTask: { type: Type.STRING },
                deliveryDecision: { type: Type.STRING },
                deliveryRecommendation: { type: Type.STRING },
              },
              required: [
                'weatherTask',
                'weatherDecision',
                'weatherRecommendation',
                'emergencyTask',
                'emergencyDecision',
                'emergencyRecommendation',
                'supplyTask',
                'supplyDecision',
                'supplyRecommendation',
                'routeTask',
                'routeDecision',
                'routeRecommendation',
                'deliveryTask',
                'deliveryDecision',
                'deliveryRecommendation',
              ],
            },
          },
        })
      );

      const parsed = parseGeminiJson<Partial<{
        weatherTask: string;
        weatherDecision: string;
        weatherRecommendation: string;
        emergencyTask: string;
        emergencyDecision: string;
        emergencyRecommendation: string;
        supplyTask: string;
        supplyDecision: string;
        supplyRecommendation: string;
        routeTask: string;
        routeDecision: string;
        routeRecommendation: string;
        deliveryTask: string;
        deliveryDecision: string;
        deliveryRecommendation: string;
      }>>(response.text);

      const nowIso = new Date().toISOString();
      const agentFieldMap: {
        id: 'weather' | 'emergency' | 'supply' | 'route' | 'delivery';
        task?: string;
        decision?: string;
        recommendation?: string;
      }[] = [
        {
          id: 'weather',
          task: parsed.weatherTask,
          decision: parsed.weatherDecision,
          recommendation: parsed.weatherRecommendation,
        },
        {
          id: 'emergency',
          task: parsed.emergencyTask,
          decision: parsed.emergencyDecision,
          recommendation: parsed.emergencyRecommendation,
        },
        {
          id: 'supply',
          task: parsed.supplyTask,
          decision: parsed.supplyDecision,
          recommendation: parsed.supplyRecommendation,
        },
        {
          id: 'route',
          task: parsed.routeTask,
          decision: parsed.routeDecision,
          recommendation: parsed.routeRecommendation,
        },
        {
          id: 'delivery',
          task: parsed.deliveryTask,
          decision: parsed.deliveryDecision,
          recommendation: parsed.deliveryRecommendation,
        },
      ];

      const executionReport: {
        agentId: string;
        name: string;
        executed: boolean;
        executionSource: string;
        detail: string;
      }[] = [];

      for (const spec of agentFieldMap) {
        const agent = db.state.agents.find((a) => a.id === spec.id);
        if (!agent) continue;
        if (spec.decision?.trim()) {
          agent.status = 'Active';
          agent.currentTask = spec.task?.trim() || agent.currentTask;
          agent.latestDecision = spec.decision.trim();
          agent.recommendation = spec.recommendation?.trim() || agent.recommendation;
          agent.executionSource = 'Live Gemini AI';
          agent.executionDetail = `Gemini sweep (gemini-4-hydrogen) executed at ${new Date(nowIso).toLocaleTimeString()}`;
          agent.timestamp = nowIso;
          executionReport.push({
            agentId: agent.id,
            name: agent.name,
            executed: true,
            executionSource: 'Live Gemini AI',
            detail: agent.latestDecision,
          });
        } else {
          agent.status = 'Error';
          agent.executionSource = 'Failed';
          agent.executionDetail = 'Gemini sweep omitted output for this agent.';
          agent.timestamp = nowIso;
          executionReport.push({
            agentId: agent.id,
            name: agent.name,
            executed: false,
            executionSource: 'Failed',
            detail: 'Gemini response did not include decision text for this agent.',
          });
        }
      }

      const successCount = executionReport.filter((r) => r.executed).length;
      addActivity(
        req.currentUser!.name,
        `Executed 5-Agent Gemini Logistics Sweep (${successCount}/5 updated)`,
        'ai_agent',
        executionReport.map((r) => `${r.agentId}: ${r.executed ? 'OK' : 'FAILED'}`).join(' | ')
      );
      saveDb(db);
      if (successCount === 0) {
        res.status(502).json({
          error: 'Gemini returned an empty sweep payload (0/5 agents executed).',
          agents: db.state.agents,
          executionReport,
        });
        return;
      }
      res.json({
        agents: db.state.agents,
        activities: db.state.activities,
        executionReport,
        poweredBy: 'Live Gemini AI (gemini-4-hydrogen)',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      const nowIso = new Date().toISOString();
      for (const agent of db.state.agents) {
        agent.status = 'Error';
        agent.executionSource = 'Failed';
        agent.executionDetail = formatted.message;
        agent.timestamp = nowIso;
      }
      saveDb(db);
      res.status(formatted.status).json({ error: formatted.message, agents: db.state.agents });
    }
  });

  // Individual AI Agent Execution Endpoint (test or invoke any of the 5 agents directly)
  app.post('/api/ai/agents/:agentId/run', requireAuth, async (req: AuthedRequest, res) => {
    const agentId = req.params.agentId as 'weather' | 'emergency' | 'supply' | 'route' | 'delivery';
    const agent = db.state.agents.find((a) => a.id === agentId);
    if (!agent) {
      res.status(404).json({ error: `Unknown agent: ${agentId}` });
      return;
    }

    const { requestId } = req.body as { requestId?: string };
    const targetReq =
      db.state.requests.find((r) => r.id === requestId) ??
      db.state.requests.find((r) => r.status !== 'Delivered') ??
      db.state.requests[0];
    const compactReq = compactRequestForPrompt(targetReq);

    try {
      const ai = getGeminiClient();
      const nowIso = new Date().toISOString();
      let prompt = '';
      let structuredData: Record<string, unknown> = {};

      if (agentId === 'emergency') {
        prompt = `You are the Emergency Request Agent for RescueNet AI.
Classify the target emergency request strictly from the live request and disaster telemetry below.
TARGET REQUEST: ${JSON.stringify(compactReq)}
ACTIVE DISASTERS: ${JSON.stringify(db.state.disasters.map((d) => ({ title: d.title, region: d.region, severity: d.severity, type: d.type, peopleAffected: d.peopleAffected })))}
WAREHOUSE ORGS: ${JSON.stringify(db.state.warehouses.map((w) => ({ id: w.id, name: w.name, org: w.managerOrg })))}
Return concise JSON with classifiedUrgency ("Critical"|"High"|"Medium"|"Low"), taskSummary, decision, recommendation, rationale.`;
        const response = await callGeminiWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  classifiedUrgency: { type: Type.STRING },
                  taskSummary: { type: Type.STRING },
                  decision: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['classifiedUrgency', 'taskSummary', 'decision', 'recommendation', 'rationale'],
              },
            },
          })
        );
        const parsed = parseGeminiJson<{
          classifiedUrgency?: string;
          taskSummary?: string;
          decision?: string;
          recommendation?: string;
          rationale?: string;
        }>(response.text);
        if (!parsed.decision) throw new Error('Empty response from Emergency Request Agent');
        agent.currentTask = parsed.taskSummary || `Classified ${targetReq?.id ?? 'queue'} (${targetReq?.locationName ?? ''})`;
        agent.latestDecision = parsed.decision;
        agent.recommendation = parsed.recommendation || parsed.rationale || agent.recommendation;
        structuredData = {
          requestId: targetReq?.id,
          classifiedUrgency: parsed.classifiedUrgency,
          rationale: parsed.rationale,
        };
      } else if (agentId === 'supply') {
        const base = targetReq ? buildDeterministicProposalBase(targetReq) : null;
        prompt = `You are the Supply Management Agent for RescueNet AI.
Check available supplies across warehouses for the target request and identify any low-stock thresholds.
TARGET REQUEST: ${JSON.stringify(compactReq)}
WAREHOUSE INVENTORY CHECK: ${JSON.stringify(base ? { warehouse: base.bestWarehouse.name, allocations: base.allocations, shortageWarning: base.shortageWarning ?? null } : null)}
FULL INVENTORY: ${JSON.stringify(db.state.inventory.map((i) => ({ name: i.name, category: i.category, qty: i.quantity, unit: i.unit, minThreshold: i.minThreshold, warehouse: i.warehouseName })))}
Return concise JSON with taskSummary, decision, recommendation.`;
        const response = await callGeminiWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  taskSummary: { type: Type.STRING },
                  decision: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                },
                required: ['taskSummary', 'decision', 'recommendation'],
              },
            },
          })
        );
        const parsed = parseGeminiJson<{
          taskSummary?: string;
          decision?: string;
          recommendation?: string;
        }>(response.text);
        if (!parsed.decision) throw new Error('Empty response from Supply Management Agent');
        agent.currentTask = parsed.taskSummary || `Audited warehouse inventory for ${targetReq?.id ?? 'all hubs'}`;
        agent.latestDecision = parsed.decision;
        agent.recommendation = parsed.recommendation || agent.recommendation;
        structuredData = {
          recommendedWarehouse: base?.bestWarehouse.name,
          allocations: base?.allocations,
          shortageWarning: base?.shortageWarning,
        };
      } else if (agentId === 'route') {
        const base = targetReq ? buildDeterministicProposalBase(targetReq) : null;
        const route =
          targetReq && base
            ? await fetchOsrmOrFallbackRoute(base.bestWarehouse.lat, base.bestWarehouse.lng, targetReq.lat, targetReq.lng)
            : null;
        const allWarehouseDistances = targetReq
          ? db.state.warehouses.map((w) => ({
              warehouse: w.name,
              city: w.city,
              straightKm: Number(haversineKm(w.lat, w.lng, targetReq.lat, targetReq.lng).toFixed(1)),
            }))
          : [];
        prompt = `You are the Route Optimization Agent for RescueNet AI.
Recommend the best warehouse and route for the target emergency request using the real OSRM / distance metrics below.
TARGET REQUEST: ${JSON.stringify(compactReq)}
WAREHOUSE DISTANCES: ${JSON.stringify(allWarehouseDistances)}
COMPUTED BEST ROUTE: ${JSON.stringify(route ? { origin: base?.bestWarehouse.name, destination: targetReq?.locationName, distanceKm: route.distanceKm, etaMinutes: route.etaMinutes, routeType: route.routeType, safetyNote: route.safetyNote } : null)}
Return concise JSON with recommendedWarehouse, taskSummary, decision, recommendation.`;
        const response = await callGeminiWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  recommendedWarehouse: { type: Type.STRING },
                  taskSummary: { type: Type.STRING },
                  decision: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                },
                required: ['recommendedWarehouse', 'taskSummary', 'decision', 'recommendation'],
              },
            },
          })
        );
        const parsed = parseGeminiJson<{
          recommendedWarehouse?: string;
          taskSummary?: string;
          decision?: string;
          recommendation?: string;
        }>(response.text);
        if (!parsed.decision) throw new Error('Empty response from Route Optimization Agent');
        agent.currentTask = parsed.taskSummary || `Evaluated routes to ${targetReq?.locationName ?? 'zone'}`;
        agent.latestDecision = parsed.decision;
        agent.recommendation = parsed.recommendation || agent.recommendation;
        structuredData = {
          recommendedWarehouse: parsed.recommendedWarehouse || base?.bestWarehouse.name,
          distanceKm: route?.distanceKm,
          etaMinutes: route?.etaMinutes,
          routeType: route?.routeType,
        };
      } else if (agentId === 'delivery') {
        const base = targetReq ? buildDeterministicProposalBase(targetReq) : null;
        prompt = `You are the Delivery Coordination Agent for RescueNet AI.
Recommend the most suitable vehicle from the live fleet for the target request and origin warehouse.
TARGET REQUEST: ${JSON.stringify(compactReq)}
ORIGIN WAREHOUSE: ${JSON.stringify(base?.bestWarehouse)}
LIVE VEHICLES: ${JSON.stringify(db.state.vehicles.map((v) => ({ id: v.id, code: v.code, type: v.type, driver: v.driverName, status: v.status, location: v.currentLocationName, capacityKg: v.capacityKg, loadKg: v.loadKg })))}
Return concise JSON with recommendedVehicleCode, taskSummary, decision, recommendation.`;
        const response = await callGeminiWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  recommendedVehicleCode: { type: Type.STRING },
                  taskSummary: { type: Type.STRING },
                  decision: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                },
                required: ['recommendedVehicleCode', 'taskSummary', 'decision', 'recommendation'],
              },
            },
          })
        );
        const parsed = parseGeminiJson<{
          recommendedVehicleCode?: string;
          taskSummary?: string;
          decision?: string;
          recommendation?: string;
        }>(response.text);
        if (!parsed.decision) throw new Error('Empty response from Delivery Coordination Agent');
        agent.currentTask = parsed.taskSummary || `Matched fleet vehicle for ${targetReq?.id ?? 'dispatch'}`;
        agent.latestDecision = parsed.decision;
        agent.recommendation = parsed.recommendation || agent.recommendation;
        structuredData = {
          recommendedVehicleCode: parsed.recommendedVehicleCode || base?.bestVehicle?.code,
          availableVehicles: db.state.vehicles.filter((v) => v.status === 'Available').map((v) => v.code),
        };
      } else {
        // weather
        prompt = `You are the Weather Intelligence Agent for RescueNet AI.
Analyze the available weather data and disaster zones (explicitly stating whether each weather reading is Simulated Demo Weather or Open-Meteo Live API), especially near ${targetReq?.locationName ?? 'Karnataka'}.
DISASTERS & WEATHER TELEMETRY: ${JSON.stringify(db.state.disasters.map((d) => ({ title: d.title, region: d.region, severity: d.severity, peopleAffected: d.peopleAffected, weather: d.weather })))}
TARGET REQUEST LOCATION: ${JSON.stringify(targetReq ? { id: targetReq.id, location: targetReq.locationName, disasterType: targetReq.disasterType } : null)}
Return concise JSON with taskSummary, decision, recommendation, dataSourcesNote.`;
        const response = await callGeminiWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  taskSummary: { type: Type.STRING },
                  decision: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                  dataSourcesNote: { type: Type.STRING },
                },
                required: ['taskSummary', 'decision', 'recommendation', 'dataSourcesNote'],
              },
            },
          })
        );
        const parsed = parseGeminiJson<{
          taskSummary?: string;
          decision?: string;
          recommendation?: string;
          dataSourcesNote?: string;
        }>(response.text);
        if (!parsed.decision) throw new Error('Empty response from Weather Intelligence Agent');
        agent.currentTask = parsed.taskSummary || `Analyzed weather risk near ${targetReq?.locationName ?? 'active zones'}`;
        agent.latestDecision = parsed.decision;
        agent.recommendation = parsed.recommendation || agent.recommendation;
        structuredData = {
          dataSourcesNote: parsed.dataSourcesNote,
          weatherSources: db.state.disasters.map((d) => ({ region: d.region, source: d.weather.source })),
        };
      }

      agent.status = 'Active';
      agent.executionSource = 'Live Gemini AI';
      agent.executionDetail = `Live gemini-4-hydrogen call executed at ${new Date(nowIso).toLocaleTimeString()}${
        targetReq ? ` for ${targetReq.id}` : ''
      }.`;
      agent.timestamp = nowIso;

      addActivity(
        req.currentUser!.name,
        `Executed ${agent.name} via Gemini AI`,
        'ai_agent',
        agent.latestDecision
      );
      saveDb(db);
      res.json({
        agent,
        agents: db.state.agents,
        result: agent.latestDecision,
        structuredData,
        executionSource: 'Live Gemini AI',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      agent.status = 'Error';
      agent.executionSource = 'Failed';
      agent.executionDetail = formatted.message;
      agent.timestamp = new Date().toISOString();
      saveDb(db);
      res.status(formatted.status).json({ error: formatted.message, agents: db.state.agents });
    }
  });

  // Gemini AI: RescueNet Assistant Chatbot (strictly grounded in actual app state)
  app.post('/api/ai/chat', requireAuth, async (req: AuthedRequest, res) => {
    const { message, history } = req.body as {
      message?: string;
      history?: { role: 'user' | 'assistant'; text: string }[];
    };
    if (!message?.trim()) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const groundedContext = {
        disasters: db.state.disasters.map((d) => ({
          id: d.id,
          title: d.title,
          type: d.type,
          region: d.region,
          severity: d.severity,
          peopleAffected: d.peopleAffected,
          status: d.status,
          weather: d.weather,
        })),
        warehouses: db.state.warehouses.map((w) => ({
          id: w.id,
          name: w.name,
          city: w.city,
          managerOrg: w.managerOrg,
        })),
        inventory: db.state.inventory.map((i) => ({
          name: i.name,
          category: i.category,
          quantity: i.quantity,
          unit: i.unit,
          minThreshold: i.minThreshold,
          lowStock: i.quantity <= i.minThreshold,
          warehouseName: i.warehouseName,
        })),
        vehicles: db.state.vehicles.map((v) => ({
          code: v.code,
          type: v.type,
          driverName: v.driverName,
          status: v.status,
          currentLocation: v.currentLocationName,
          destination: v.destinationName ?? null,
          capacityKg: v.capacityKg,
          loadKg: v.loadKg,
        })),
        emergencyRequests: db.state.requests.map((r) => ({
          id: r.id,
          location: r.locationName,
          disasterType: r.disasterType,
          urgency: r.urgency,
          status: r.status,
          peopleAffected: r.peopleAffected,
          requiredSupplies: r.requiredSupplies,
          assignedVehicleId: r.assignedVehicleId ?? null,
        })),
      };

      const conversationHistory = (history ?? [])
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'User' : 'RescueNet Assistant'}: ${m.text}`)
        .join('\n');

      const prompt = `${conversationHistory ? `CONVERSATION HISTORY:\n${conversationHistory}\n\n` : ''}USER QUESTION: ${message.trim()}

LIVE APPLICATION DATA (USE ONLY THESE FACTS):
${JSON.stringify(groundedContext)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are RescueNet Assistant, an emergency response and disaster supply chain operations copilot. Answer strictly using the LIVE APPLICATION DATA JSON provided in the prompt. Never invent warehouses, vehicle codes, stock quantities, or requests that are not in the JSON. Include exact numbers, vehicle codes, warehouse names, and request IDs when relevant. Note clearly when referring to simulated demo data. Keep answers concise, structured, and immediately actionable for emergency coordinators.',
        },
      });

      res.json({
        reply: response.text ?? 'Unable to generate a response.',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // OpenStreetMap tile proxy with compliant User-Agent & in-memory cache
  // Prevents iframe Referer/User-Agent blocks from tile.openstreetmap.org
  const tileCache = new Map<string, { buf: Buffer; contentType: string; cachedAt: number }>();
  app.get('/api/tiles/:z/:x/:y.png', async (req, res) => {
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 19 ||
      x < 0 ||
      y < 0
    ) {
      res.status(400).send('Invalid tile coordinates');
      return;
    }

    const key = `${z}/${x}/${y}`;
    const cached = tileCache.get(key);
    if (cached && Date.now() - cached.cachedAt < 24 * 60 * 60 * 1000) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buf);
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
        headers: {
          'User-Agent': 'RescueNetAI-EmergencyCommand/1.0 (+https://rescuenet.ai)',
          Accept: 'image/png,image/*;q=0.8',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok || upstream.headers.get('x-blocked')) {
        res.status(502).send('Tile upstream unavailable');
        return;
      }

      const arrBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      const contentType = upstream.headers.get('content-type') || 'image/png';

      if (tileCache.size >= 500) {
        const firstKey = tileCache.keys().next().value;
        if (firstKey) tileCache.delete(firstKey);
      }
      tileCache.set(key, { buf, contentType, cachedAt: Date.now() });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(504).send('Tile fetch timeout');
    }
  });

  // Vite dev middleware or static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  await hydrateDemoVehicleRoutes();

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`RescueNet AI command server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
