import type {
  AgentState,
  Disaster,
  EmergencyRequest,
  NotificationItem,
  RescueNetState,
  SupplyItem,
  UserAccount,
  UserRole,
  Vehicle,
  ActivityLog,
} from '../types';

const TOKEN_KEY = 'rescuenet_auth_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  login: (payload: { email?: string; password?: string; demoRole?: UserRole }) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    organization: string;
    assignedRegion: string;
  }) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => apiRequest<{ user: UserAccount }>('/api/auth/me'),

  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getState: () => apiRequest<RescueNetState>('/api/state'),

  toggleSimulation: (enabled: boolean) =>
    apiRequest<{ simulatedVehicleMovement: boolean }>('/api/settings/simulation', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  resetDemo: () => apiRequest<RescueNetState>('/api/settings/reset-demo', { method: 'POST' }),

  updateUser: (id: string, payload: Partial<UserAccount>) =>
    apiRequest<{ user: UserAccount }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createDisaster: (payload: Partial<Disaster>) =>
    apiRequest<Disaster>('/api/disasters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDisaster: (id: string, payload: Partial<Disaster>) =>
    apiRequest<Disaster>(`/api/disasters/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  refreshDisasterWeather: (id: string) =>
    apiRequest<Disaster>(`/api/disasters/${id}/refresh-weather`, {
      method: 'POST',
    }),

  createSupply: (payload: Partial<SupplyItem>) =>
    apiRequest<SupplyItem>('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSupply: (id: string, payload: Partial<SupplyItem>) =>
    apiRequest<SupplyItem>(`/api/inventory/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSupply: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/inventory/${id}`, { method: 'DELETE' }),

  createVehicle: (payload: Partial<Vehicle>) =>
    apiRequest<Vehicle>('/api/vehicles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVehicle: (id: string, payload: Partial<Vehicle>) =>
    apiRequest<{ vehicle: Vehicle; state: RescueNetState }>(`/api/vehicles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createRequest: (payload: Partial<EmergencyRequest>) =>
    apiRequest<{ request: EmergencyRequest; geminiError?: string; state: RescueNetState }>(
      '/api/requests',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  runRequestAgents: (id: string) =>
    apiRequest<{ request: EmergencyRequest; geminiError?: string; state: RescueNetState }>(
      `/api/requests/${id}/run-agents`,
      { method: 'POST' }
    ),

  approveDispatch: (id: string, payload: { warehouseId?: string; vehicleId?: string }) =>
    apiRequest<{ request: EmergencyRequest; deductedSummary?: string[]; state: RescueNetState }>(
      `/api/requests/${id}/approve-dispatch`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  recommendRoute: (requestId: string) =>
    apiRequest<{
      requestId: string;
      recommendedWarehouse: { id: string; name: string; city: string; lat: number; lng: number };
      recommendedVehicle: Vehicle | null;
      allocations: { category: string; requestedQty: number; availableQty: number; sufficient: boolean }[];
      shortageWarning?: string;
      straightLineKm: number;
      route: {
        distanceKm: number;
        etaMinutes: number;
        routeType: 'OSRM Live Route' | 'Simulated Direct Corridor (Unverified)';
        safetyNote: string;
        coordinates: [number, number][];
      };
      reason: string;
    }>('/api/ai/recommend-route', {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    }),

  runSimulation: () =>
    apiRequest<{ request: EmergencyRequest; geminiError?: string; state: RescueNetState }>(
      '/api/simulation/run',
      { method: 'POST' }
    ),

  updateRequestStatus: (id: string, status: EmergencyRequest['status']) =>
    apiRequest<{ request: EmergencyRequest; state: RescueNetState }>(
      `/api/requests/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),

  markNotificationRead: (id?: string) =>
    apiRequest<{ notifications: NotificationItem[] }>('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),

  fetchRoute: (fromLat: number, fromLng: number, toLat: number, toLng: number) =>
    apiRequest<{
      distanceKm: number;
      etaMinutes: number;
      routeType: 'OSRM Live Route' | 'Simulated Direct Corridor (Unverified)';
      safetyNote: string;
      coordinates: [number, number][];
    }>(`/api/route?fromLat=${fromLat}&fromLng=${fromLng}&toLat=${toLat}&toLng=${toLng}`),

  analyzeWeatherRisk: () =>
    apiRequest<{ analysis: string; agents: AgentState[] }>('/api/ai/weather-risk', {
      method: 'POST',
    }),

  optimizeFleet: () =>
    apiRequest<{
      agents: AgentState[];
      activities: ActivityLog[];
      executionReport: {
        agentId: string;
        name: string;
        executed: boolean;
        executionSource: string;
        detail: string;
      }[];
      poweredBy: string;
    }>('/api/ai/optimize-fleet', {
      method: 'POST',
    }),

  runSingleAgent: (agentId: 'weather' | 'emergency' | 'supply' | 'route' | 'delivery', requestId?: string) =>
    apiRequest<{
      agent: AgentState;
      agents: AgentState[];
      result: string;
      structuredData?: Record<string, unknown>;
      executionSource: 'Live Gemini AI';
    }>(`/api/ai/agents/${agentId}/run`, {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    }),

  chat: (message: string, history: { role: 'user' | 'assistant'; text: string }[]) =>
    apiRequest<{ reply: string; timestamp: string }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    }),
};
