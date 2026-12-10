import { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  MapPin,
  Package,
  Play,
  ShieldAlert,
  Truck,
  Users,
} from 'lucide-react';
import type { EmergencyRequest, RescueNetState, UserAccount } from '../types';
import { api } from '../lib/api';
import { sortRequestsByPriority } from '../lib/priority';
import { formatRelativeTime, getSeverityTone, StatusText } from './StatusText';

interface OverviewDashboardProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onStateChange: (state: RescueNetState) => void;
  onNavigate: (tab: string) => void;
  onSelectRequestOnMap: (requestId: string) => void;
}

const VEHICLE_COLORS: Record<string, string> = {
  Available: '#16A34A',
  Assigned: '#2563EB',
  'On the way': '#0EA5E9',
  Delivered: '#10B981',
  Delayed: '#DC2626',
};

export function OverviewDashboard({
  state,
  currentUser,
  onStateChange,
  onNavigate,
  onSelectRequestOnMap,
}: OverviewDashboardProps) {
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<{
    request: EmergencyRequest;
    geminiError?: string;
  } | null>(null);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);

  const activeDisasters = state.disasters.filter((d) => d.status !== 'Contained').length;
  const peopleAffected = state.disasters.reduce((acc, d) => acc + d.peopleAffected, 0);
  const totalAvailableSupplies = state.inventory.reduce((acc, i) => acc + i.quantity, 0);
  const activeVehicles = state.vehicles.filter((v) => v.status !== 'Available').length;
  const pendingRequests = state.requests.filter((r) => r.status !== 'Delivered').length;
  const successfulDeliveries = state.requests.filter((r) => r.status === 'Delivered').length;
  const criticalRequests = state.requests.filter(
    (r) => r.urgency === 'Critical' && r.status !== 'Delivered'
  );
  const criticalAlerts =
    criticalRequests.length +
    state.disasters.filter((d) => d.severity === 'Critical').length +
    state.inventory.filter((i) => i.quantity <= i.minThreshold).length;

  const prioritizedRequests = sortRequestsByPriority(state.requests);
  const activeTrackedDeliveries = state.vehicles.filter(
    (v) => v.assignedRequestId || v.status !== 'Available'
  );

  // Actionable AI Recommendations derived directly from live state
  const lowStockItems = state.inventory.filter((i) => i.quantity <= i.minThreshold);
  const unapprovedCritical = criticalRequests.filter(
    (r) => r.status === 'Submitted' || r.status === 'Under Review'
  );
  const delayedVehicles = state.vehicles.filter((v) => v.status === 'Delayed');

  const actionableRecommendations: {
    id: string;
    title: string;
    detail: string;
    tone: 'critical' | 'warning' | 'info';
    actionLabel: string;
    onAction: () => void;
  }[] = [];

  if (unapprovedCritical.length > 0) {
    const top = unapprovedCritical[0];
    actionableRecommendations.push({
      id: `rec-crit-${top.id}`,
      title: `Dispatch Approval Needed: ${top.id} (${top.locationName})`,
      detail: `${top.peopleAffected} people affected. AI agents staged ${
        top.workflowProposal?.supplyCheck.warehouseName ?? 'nearest warehouse'
      } + ${top.workflowProposal?.deliveryProposal.vehicleCode ?? 'available unit'}.`,
      tone: 'critical',
      actionLabel: 'Review & Dispatch',
      onAction: () => onNavigate('requests'),
    });
  }
  if (lowStockItems.length > 0) {
    const lowest = [...lowStockItems].sort(
      (a, b) => a.quantity / a.minThreshold - b.quantity / b.minThreshold
    )[0];
    actionableRecommendations.push({
      id: `rec-stock-${lowest.id}`,
      title: `Replenish ${lowest.category} at ${lowest.warehouseName}`,
      detail: `${lowest.name} is at ${lowest.quantity} ${lowest.unit} (safety threshold: ${lowest.minThreshold}). ${lowStockItems.length} total supply lines need restocking.`,
      tone: 'warning',
      actionLabel: 'Open Inventory',
      onAction: () => onNavigate('inventory'),
    });
  }
  if (delayedVehicles.length > 0) {
    const dv = delayedVehicles[0];
    actionableRecommendations.push({
      id: `rec-delay-${dv.id}`,
      title: `Reroute or Support Delayed Vehicle ${dv.code}`,
      detail: `${dv.driverName} slowed en route to ${dv.destinationName ?? 'destination'} (${dv.currentLocationName}). Inspect alternate OSRM corridor.`,
      tone: 'warning',
      actionLabel: 'Inspect Route Map',
      onAction: () =>
        dv.assignedRequestId
          ? onSelectRequestOnMap(dv.assignedRequestId)
          : onNavigate('map'),
    });
  }
  const latestSupplyAgent = state.agents.find((a) => a.id === 'supply');
  if (latestSupplyAgent) {
    actionableRecommendations.push({
      id: 'rec-agent-supply',
      title: 'Supply Management Agent Insight',
      detail: latestSupplyAgent.recommendation,
      tone: 'info',
      actionLabel: 'AI Command Center',
      onAction: () => onNavigate('agents'),
    });
  }

  const handleRunSimulation = async () => {
    setSimRunning(true);
    setDispatchNotice(null);
    try {
      const res = await api.runSimulation();
      onStateChange(res.state);
      setSimResult({ request: res.request, geminiError: res.geminiError });
    } catch (err) {
      setDispatchNotice(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setSimRunning(false);
    }
  };

  const handleApproveSimulated = async (reqId: string) => {
    setDispatchBusy(true);
    setDispatchNotice(null);
    try {
      const res = await api.approveDispatch(reqId, {});
      onStateChange(res.state);
      setSimResult((prev) => (prev ? { ...prev, request: res.request } : null));
      setDispatchNotice(
        `Approved & dispatched ${reqId}. Deducted: ${
          res.deductedSummary?.join(', ') || 'allocated stock'
        }. Vehicle is now moving live along its route.`
      );
    } catch (err) {
      setDispatchNotice(err instanceof Error ? err.message : 'Dispatch approval failed');
    } finally {
      setDispatchBusy(false);
    }
  };

  // Chart 1: Supplies Available vs Requested by Category
  const categoryMap = new Map<string, { category: string; available: number; requested: number }>();
  for (const item of state.inventory) {
    const existing = categoryMap.get(item.category) ?? {
      category: item.category.replace(' kits', '').replace(' packets', ''),
      available: 0,
      requested: 0,
    };
    existing.available += item.quantity;
    categoryMap.set(item.category, existing);
  }
  for (const req of state.requests) {
    for (const need of req.requiredSupplies) {
      const existing = categoryMap.get(need.category) ?? {
        category: need.category.replace(' kits', '').replace(' packets', ''),
        available: 0,
        requested: 0,
      };
      existing.requested += need.quantity;
      categoryMap.set(need.category, existing);
    }
  }
  const suppliesChartData = Array.from(categoryMap.values());

  // Chart 2: Emergency Requests by Location
  const regionBuckets: Record<
    string,
    { region: string; critical: number; high: number; other: number }
  > = {
    Bengaluru: { region: 'Bengaluru', critical: 0, high: 0, other: 0 },
    'Coastal/Mangaluru': { region: 'Coastal/MLR', critical: 0, high: 0, other: 0 },
    'Kodagu Hills': { region: 'Kodagu', critical: 0, high: 0, other: 0 },
    Mysuru: { region: 'Mysuru', critical: 0, high: 0, other: 0 },
  };
  for (const req of state.requests) {
    const loc = req.locationName.toLowerCase();
    const key = loc.includes('bengaluru')
      ? 'Bengaluru'
      : loc.includes('mangaluru') ||
        loc.includes('coastal') ||
        loc.includes('surathkal') ||
        loc.includes('mulki')
      ? 'Coastal/Mangaluru'
      : loc.includes('kodagu') || loc.includes('madikeri') || loc.includes('kushalnagar')
      ? 'Kodagu Hills'
      : 'Mysuru';
    if (req.urgency === 'Critical') regionBuckets[key].critical += 1;
    else if (req.urgency === 'High') regionBuckets[key].high += 1;
    else regionBuckets[key].other += 1;
  }
  const requestsByLocationData = Object.values(regionBuckets);

  // Chart 3: Vehicle Delivery Status
  const vehicleStatusCounts = ['Available', 'Assigned', 'On the way', 'Delayed', 'Delivered']
    .map((status) => ({
      name: status,
      value: state.vehicles.filter((v) => v.status === status).length,
    }))
    .filter((entry) => entry.value > 0);

  // Chart 4: Disaster Severity Statistics
  const severityData = (['Critical', 'High', 'Moderate', 'Low'] as const).map((sev) => {
    const matches = state.disasters.filter((d) => d.severity === sev);
    return {
      severity: sev,
      zones: matches.length,
      affectedHundreds: Math.round(matches.reduce((s, d) => s + d.peopleAffected, 0) / 100),
    };
  });

  const unreadNotifications = state.notifications.filter((n) => !n.read).slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Top Role Context Strip + Run Emergency Simulation */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <span>Demo Data Active</span>
            <span aria-hidden="true">·</span>
            <span>Role: {currentUser.role.replace('_', ' ')}</span>
            <span aria-hidden="true">·</span>
            <span>{currentUser.assignedRegion}</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900">Emergency Command Overview</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={simRunning}
            onClick={handleRunSimulation}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{simRunning ? 'Simulating 5 AI Agents...' : 'Run Emergency Simulation'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('requests')}
            className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Requests Queue</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Open Live Map</span>
          </button>
        </div>
      </div>

      {/* Live 5-Agent Demonstration Workflow Result */}
      {(simResult || dispatchNotice) && (
        <div className="bg-white rounded-xl border border-red-200 p-5 space-y-4">
          {dispatchNotice && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
              {dispatchNotice}
            </div>
          )}
          {simResult && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-red-700 font-semibold mb-0.5">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Emergency Simulation Active · {simResult.request.id}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {simResult.request.locationName} ({simResult.request.peopleAffected} people affected)
                  </h3>
                  {simResult.geminiError && (
                    <p className="text-xs text-amber-700 mt-1">
                      Logistics workflow completed ({simResult.geminiError}).
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {currentUser.role === 'ADMIN' && simResult.request.status !== 'In Transit' && simResult.request.status !== 'Delivered' && (
                    <button
                      type="button"
                      disabled={dispatchBusy}
                      onClick={() => handleApproveSimulated(simResult.request.id)}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{dispatchBusy ? 'Dispatching...' : 'Approve & Dispatch Relief'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectRequestOnMap(simResult.request.id)}
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Track on Live Map</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimResult(null)}
                    className="px-2.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>

              {simResult.request.workflowProposal && (
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-100">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-900 mb-1">1. Weather Agent</div>
                    <p className="text-slate-600">
                      {simResult.request.workflowProposal.weatherAssessment?.agentSummary}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-900 mb-1">2. Emergency Agent</div>
                    <p className="text-slate-600">
                      {simResult.request.workflowProposal.urgencyAssessment.agentSummary}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-900 mb-1">3. Supply Agent</div>
                    <p className="text-slate-600">
                      {simResult.request.workflowProposal.supplyCheck.agentSummary}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-900 mb-1">4. Route Agent</div>
                    <p className="text-slate-600">
                      {simResult.request.workflowProposal.routePlan.agentSummary}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-900 mb-1">5. Delivery Agent</div>
                    <p className="text-slate-600">
                      {simResult.request.workflowProposal.deliveryProposal.agentSummary}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 7 Operational KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Active Disasters</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{activeDisasters}</div>
          <div className="text-xs text-slate-500 mt-1">Tracked zones</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>People Affected</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {peopleAffected.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">Estimated impacted</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Available Supplies</span>
            <Package className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {totalAvailableSupplies.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">Across {state.warehouses.length} hubs</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Active Vehicles</span>
            <Truck className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {activeVehicles} / {state.vehicles.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Assigned or en route</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Pending Requests</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{pendingRequests}</div>
          <div className="text-xs text-slate-500 mt-1">Awaiting delivery</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-2">
            <span>Successful Deliveries</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums">
            {successfulDeliveries}
          </div>
          <div className="text-xs text-slate-500 mt-1">Confirmed completed</div>
        </div>

        <div className="bg-white rounded-xl border border-red-200 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-red-700 mb-2">
            <span>Critical Alerts</span>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <div className="text-2xl font-bold text-red-700 tabular-nums">{criticalAlerts}</div>
          <div className="text-xs text-red-600 mt-1">Requests, zones & low stock</div>
        </div>
      </div>

      {/* Live Delivery Tracking + Actionable AI Recommendations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Live Delivery Tracking</h3>
              <p className="text-xs text-slate-500">
                Real-time route progress, source warehouse, destination, and ETA
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vehicles')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Fleet Console</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2 pr-3">Vehicle ID</th>
                  <th className="py-2 pr-3">Source Warehouse</th>
                  <th className="py-2 pr-3">Destination</th>
                  <th className="py-2 pr-3">ETA</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeTrackedDeliveries.map((v) => {
                  const pct =
                    v.status === 'Delivered'
                      ? 100
                      : v.routeCoordinates && v.routeCoordinates.length > 1
                      ? Math.round(
                          ((v.routeProgressIndex ?? 0) / (v.routeCoordinates.length - 1)) * 100
                        )
                      : v.status === 'On the way'
                      ? 45
                      : 10;
                  return (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <div className="font-mono font-bold text-slate-900">{v.code}</div>
                        <div className="text-[11px] text-slate-500">{v.driverName}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {v.sourceWarehouseName || 'Central Relief Hub'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">
                          {v.destinationName || 'Standby'}
                        </div>
                        <div className="w-28 h-1.5 bg-slate-200 rounded-full mt-1 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              v.status === 'Delivered'
                                ? 'bg-emerald-600'
                                : v.status === 'Delayed'
                                ? 'bg-red-600'
                                : 'bg-blue-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {v.status === 'Delivered'
                          ? 'Arrived'
                          : typeof v.etaMinutes === 'number'
                          ? `${v.etaMinutes} min`
                          : '18 min'}
                      </td>
                      <td className="py-2.5">
                        <StatusText label={v.status} tone={getSeverityTone(v.status)} />
                      </td>
                    </tr>
                  );
                })}
                {activeTrackedDeliveries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No active deliveries right now. Approve a request to dispatch a vehicle.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900">Actionable AI Recommendations</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              5 Agents
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {actionableRecommendations.map((rec) => (
              <div
                key={rec.id}
                className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <StatusText
                    label={rec.tone === 'critical' ? 'Urgent Action' : rec.tone === 'warning' ? 'Supply / Fleet Warning' : 'AI Optimization'}
                    tone={rec.tone}
                  />
                  <div className="text-xs font-bold text-slate-900">{rec.title}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{rec.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={rec.onAction}
                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {rec.actionLabel}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4 Interactive Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Supplies Available vs. Requested by Category
              </h3>
              <p className="text-xs text-slate-500">
                Live warehouse stock compared against cumulative relief demand
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Manage Stock</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={suppliesChartData}
                margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="available" name="Available Stock" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="requested" name="Total Requested" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Emergency Requests by Location</h3>
              <p className="text-xs text-slate-500">
                Urgency distribution across active Karnataka sectors
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View Requests</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={requestsByLocationData}
                margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="region" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="critical" name="Critical" stackId="a" fill="#DC2626" />
                <Bar dataKey="high" name="High" stackId="a" fill="#D97706" />
                <Bar
                  dataKey="other"
                  name="Medium / Low"
                  stackId="a"
                  fill="#2563EB"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Vehicle Delivery Status</h3>
              <p className="text-xs text-slate-500">
                Real-time operational status across {state.vehicles.length} relief units
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vehicles')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Track Fleet</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={vehicleStatusCounts}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={88}
                  paddingAngle={3}
                >
                  {vehicleStatusCounts.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={VEHICLE_COLORS[entry.name] ?? '#64748B'}
                    />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Disaster Severity Statistics</h3>
              <p className="text-xs text-slate-500">
                Active incident zones and impacted population (hundreds)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('disasters')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Weather Monitor</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="severity" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="zones" name="Incident Zones" fill="#0F172A" radius={[4, 4, 0, 0]} />
                <Bar
                  dataKey="affectedHundreds"
                  name="People Affected (x100)"
                  fill="#DC2626"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Operational Panels: Priority Requests (Critical First) + Activities + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Priority Requests Queue</h3>
              <p className="text-[11px] text-slate-500">Critical requests pinned at top</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              All ({state.requests.length})
            </button>
          </div>
          <div className="space-y-2">
            {prioritizedRequests
              .filter((r) => r.status !== 'Delivered')
              .slice(0, 6)
              .map((req) => {
                const isCritical = req.urgency === 'Critical';
                return (
                  <div
                    key={req.id}
                    className={`p-3 rounded-lg border flex items-start justify-between gap-3 ${
                      isCritical
                        ? 'bg-red-50/70 border-red-200'
                        : 'bg-white border-slate-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 mb-0.5">
                        <span className="font-mono font-semibold text-slate-800">{req.id}</span>
                        <span aria-hidden="true">·</span>
                        <StatusText label={req.urgency} tone={getSeverityTone(req.urgency)} />
                        <span aria-hidden="true">·</span>
                        <span>{req.peopleAffected} people</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {req.locationName}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Status: {req.status} · {formatRelativeTime(req.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectRequestOnMap(req.id)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Route Map
                    </button>
                  </div>
                );
              })}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900">Recent Emergency Activities</h3>
            <span className="text-xs text-slate-500">Live log</span>
          </div>
          <div className="divide-y divide-slate-100">
            {state.activities.slice(0, 6).map((act) => (
              <div key={act.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-0.5">
                  <span className="font-semibold text-slate-700">{act.actor}</span>
                  <span className="tabular-nums">{formatRelativeTime(act.timestamp)}</span>
                </div>
                <div className="text-sm font-medium text-slate-900">{act.action}</div>
                <div className="text-xs text-slate-500 mt-0.5">{act.detail}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900">Critical Notifications</h3>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              Center
            </button>
          </div>
          {unreadNotifications.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              All notifications have been acknowledged.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {unreadNotifications.map((n) => (
                <div key={n.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs mb-0.5">
                    <StatusText
                      label={n.type.replace('_', ' ')}
                      tone={
                        n.type === 'critical_request' || n.type === 'vehicle_delay'
                          ? 'critical'
                          : n.type === 'delivery_success'
                          ? 'success'
                          : 'warning'
                      }
                    />
                    <span className="text-slate-400 tabular-nums">
                      {formatRelativeTime(n.timestamp)}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900">{n.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5 line-clamp-2">{n.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
