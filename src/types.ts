export type UserRole = 'ADMIN' | 'RELIEF_ORGANIZATION' | 'VOLUNTEER';

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  organization: string;
  assignedRegion: string;
  active: boolean;
  createdAt: string;
  isDemo?: boolean;
}

export type DisasterSeverity = 'Low' | 'Moderate' | 'High' | 'Critical';
export type DisasterType = 'Flood' | 'Cyclone' | 'Landslide' | 'Earthquake' | 'Severe Storm';

export interface WeatherSnapshot {
  tempC: number;
  rainfallMm: number;
  windKmh: number;
  humidityPct: number;
  alertLabel: string;
  floodRiskIndex: 'Low' | 'Moderate' | 'High' | 'Severe';
  source: 'Simulated Demo Weather' | 'Open-Meteo Live API';
  updatedAt: string;
}

export interface Disaster {
  id: string;
  title: string;
  type: DisasterType;
  region: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  severity: DisasterSeverity;
  peopleAffected: number;
  status: 'Active' | 'Monitoring' | 'Contained';
  description: string;
  reportedAt: string;
  weather: WeatherSnapshot;
  aiRiskSummary?: string;
  isDemo: boolean;
}

export interface Warehouse {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  capacityUnits: number;
  managerOrg: string;
  contact: string;
  isDemo: boolean;
}

export type SupplyCategory =
  | 'Drinking water'
  | 'Food packets'
  | 'Medicines'
  | 'First-aid kits'
  | 'Blankets'
  | 'Clothes'
  | 'Rescue equipment'
  | 'Sanitation kits';

export const SUPPLY_CATEGORIES: SupplyCategory[] = [
  'Drinking water',
  'Food packets',
  'Medicines',
  'First-aid kits',
  'Blankets',
  'Clothes',
  'Rescue equipment',
  'Sanitation kits',
];

export interface SupplyItem {
  id: string;
  name: string;
  category: SupplyCategory;
  quantity: number;
  unit: string;
  minThreshold: number;
  warehouseId: string;
  warehouseName: string;
  lastUpdated: string;
  isDemo: boolean;
}

export type VehicleStatus = 'Available' | 'Assigned' | 'On the way' | 'Delivered' | 'Delayed';

export interface Vehicle {
  id: string;
  code: string;
  type: string;
  driverName: string;
  driverContact: string;
  assignedVolunteerId?: string;
  currentLocationName: string;
  lat: number;
  lng: number;
  sourceWarehouseName?: string;
  destinationName?: string;
  destinationLat?: number;
  destinationLng?: number;
  assignedRequestId?: string;
  etaMinutes?: number;
  routeCoordinates?: [number, number][];
  routeProgressIndex?: number;
  capacityKg: number;
  loadKg: number;
  status: VehicleStatus;
  speedKmh: number;
  lastUpdated: string;
  isDemo: boolean;
}

export interface FacilityMarker {
  id: string;
  name: string;
  kind: 'Hospital' | 'Shelter';
  city: string;
  lat: number;
  lng: number;
  capacity: number;
  occupancy: number;
  contact: string;
  isDemo: boolean;
}

export type UrgencyLevel = 'Critical' | 'High' | 'Medium' | 'Low';
export type RequestStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Approved'
  | 'Assigned'
  | 'In Transit'
  | 'Delivered';

export interface RequestedSupplyItem {
  category: SupplyCategory;
  quantity: number;
}

export interface ProposedAllocation {
  supplyId: string;
  name: string;
  category: SupplyCategory;
  requestedQty: number;
  availableQty: number;
  allocatedQty: number;
  sufficient: boolean;
}

export interface AgentWorkflowProposal {
  requestId: string;
  weatherAssessment?: {
    nearestDisaster: string;
    weatherCondition: string;
    agentSummary: string;
  };
  urgencyAssessment: {
    level: UrgencyLevel;
    scoreReason: string;
    recommendedOrg: string;
    agentSummary: string;
  };
  supplyCheck: {
    warehouseId: string;
    warehouseName: string;
    allocations: ProposedAllocation[];
    shortageWarning?: string;
    agentSummary: string;
  };
  routePlan: {
    originName: string;
    destinationName: string;
    distanceKm: number;
    etaMinutes: number;
    routeType: 'OSRM Live Route' | 'Simulated Direct Corridor (Unverified)';
    safetyNote: string;
    coordinates: [number, number][];
    agentSummary: string;
  };
  deliveryProposal: {
    vehicleId: string;
    vehicleCode: string;
    driverName: string;
    vehicleType: string;
    agentSummary: string;
  };
  generatedAt: string;
  poweredBy: 'Gemini AI' | 'Deterministic Logistics Fallback';
  approvalStatus: 'Pending Admin Approval' | 'Approved & Dispatched' | 'Rejected';
}

export interface EmergencyRequest {
  id: string;
  requesterName: string;
  contactNumber: string;
  locationName: string;
  lat: number;
  lng: number;
  disasterType: DisasterType;
  peopleAffected: number;
  requiredSupplies: RequestedSupplyItem[];
  description: string;
  urgency: UrgencyLevel;
  status: RequestStatus;
  assignedOrg?: string;
  assignedWarehouseId?: string;
  assignedVehicleId?: string;
  workflowProposal?: AgentWorkflowProposal;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string;
  responseTimeMinutes?: number;
  isDemo: boolean;
}

export type AgentId = 'weather' | 'supply' | 'route' | 'emergency' | 'delivery';

export interface AgentState {
  id: AgentId;
  name: string;
  specialty: string;
  status: 'Active' | 'Processing' | 'Waiting' | 'Error';
  currentTask: string;
  latestDecision: string;
  recommendation: string;
  executionSource?: 'Live Gemini AI' | 'Deterministic Engine' | 'Seed / Simulated' | 'Failed';
  executionDetail?: string;
  timestamp: string;
}

export interface NotificationItem {
  id: string;
  type:
    | 'critical_request'
    | 'low_inventory'
    | 'weather_alert'
    | 'vehicle_delay'
    | 'delivery_success'
    | 'pending_approval';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  relatedId?: string;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  category: 'dispatch' | 'inventory' | 'ai_agent' | 'disaster' | 'delivery';
  detail: string;
}

export interface RescueNetState {
  users: UserAccount[];
  disasters: Disaster[];
  warehouses: Warehouse[];
  facilities: FacilityMarker[];
  inventory: SupplyItem[];
  vehicles: Vehicle[];
  requests: EmergencyRequest[];
  agents: AgentState[];
  notifications: NotificationItem[];
  activities: ActivityLog[];
  demoMode: boolean;
  simulatedVehicleMovement: boolean;
}
