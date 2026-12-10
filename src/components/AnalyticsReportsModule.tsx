import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Download } from 'lucide-react';
import type { RescueNetState } from '../types';

interface AnalyticsReportsModuleProps {
  state: RescueNetState;
}

export function AnalyticsReportsModule({ state }: AnalyticsReportsModuleProps) {
  const totalRequests = state.requests.length;
  const deliveredRequests = state.requests.filter((r) => r.status === 'Delivered');
  const deliverySuccessPct =
    totalRequests > 0 ? Math.round((deliveredRequests.length / totalRequests) * 100) : 0;

  const responseTimes = deliveredRequests
    .map((r) => r.responseTimeMinutes)
    .filter((v): v is number => typeof v === 'number');
  const avgResponseMins =
    responseTimes.length > 0
      ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
      : 175;

  const totalSuppliesDistributed = state.requests
    .filter((r) => r.status === 'In Transit' || r.status === 'Delivered' || r.status === 'Assigned')
    .reduce(
      (sum, r) => sum + r.requiredSupplies.reduce((s, item) => s + item.quantity, 0),
      0
    );

  // Warehouse performance
  const warehousePerf = state.warehouses.map((w) => {
    const stockUnits = state.inventory
      .filter((i) => i.warehouseId === w.id)
      .reduce((s, i) => s + i.quantity, 0);
    const lowStockLots = state.inventory.filter(
      (i) => i.warehouseId === w.id && i.quantity <= i.minThreshold
    ).length;
    const assignedReqs = state.requests.filter((r) => r.assignedWarehouseId === w.id);
    const completedReqs = assignedReqs.filter((r) => r.status === 'Delivered').length;
    return {
      id: w.id,
      name: w.name,
      shortName: w.name.split(' ')[0],
      city: w.city,
      stockUnits,
      lowStockLots,
      dispatches: assignedReqs.length,
      completed: completedReqs,
    };
  });

  // Disaster-wise resource distribution
  const disasterTypes = ['Flood', 'Cyclone', 'Landslide', 'Severe Storm', 'Earthquake'] as const;
  const disasterDistribution = disasterTypes
    .map((dt) => {
      const matchingReqs = state.requests.filter((r) => r.disasterType === dt);
      const supplyUnits = matchingReqs.reduce(
        (sum, r) => sum + r.requiredSupplies.reduce((s, item) => s + item.quantity, 0),
        0
      );
      const people = matchingReqs.reduce((sum, r) => sum + r.peopleAffected, 0);
      return {
        disasterType: dt,
        requests: matchingReqs.length,
        supplyUnits,
        people,
      };
    })
    .filter((d) => d.requests > 0);

  const handleDownloadCsv = () => {
    const headers = [
      'Request ID',
      'Location',
      'Disaster Type',
      'Urgency',
      'Status',
      'People Affected',
      'Total Supply Units',
      'Assigned Warehouse',
      'Assigned Vehicle',
      'Created At',
      'Data Source',
    ];

    const rows = state.requests.map((r) => {
      const wh = state.warehouses.find((w) => w.id === r.assignedWarehouseId)?.name || 'Unassigned';
      const veh = state.vehicles.find((v) => v.id === r.assignedVehicleId)?.code || 'Unassigned';
      const units = r.requiredSupplies.reduce((s, i) => s + i.quantity, 0);
      return [
        r.id,
        `"${r.locationName.replace(/"/g, '""')}"`,
        r.disasterType,
        r.urgency,
        r.status,
        r.peopleAffected,
        units,
        `"${wh}"`,
        veh,
        r.createdAt,
        r.isDemo ? 'Simulated Demo' : 'User Submitted',
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rescuenet-relief-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Analytics & Operational Reports</h2>
          <p className="text-xs text-slate-500">
            Performance metrics across warehouses, dispatches, and disaster categories
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Download CSV Report</span>
        </button>
      </div>

      {/* 4 Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium text-slate-500">Total Supplies Dispatched</div>
          <div className="text-3xl font-bold text-slate-900 tabular-nums mt-1">
            {totalSuppliesDistributed.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">Units assigned, in transit, or delivered</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium text-slate-500">Total Emergency Requests</div>
          <div className="text-3xl font-bold text-slate-900 tabular-nums mt-1">
            {totalRequests}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {deliveredRequests.length} completed · {totalRequests - deliveredRequests.length} active
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium text-slate-500">Average Response Time</div>
          <div className="text-3xl font-bold text-blue-700 tabular-nums mt-1">
            {avgResponseMins} min
          </div>
          <div className="text-xs text-slate-500 mt-1">From intake to confirmed handoff</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-medium text-slate-500">Successful Delivery Rate</div>
          <div className="text-3xl font-bold text-emerald-700 tabular-nums mt-1">
            {deliverySuccessPct}%
          </div>
          <div className="text-xs text-slate-500 mt-1">Confirmed field deliveries</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Warehouse Performance</h3>
          <p className="text-xs text-slate-500 mb-4">
            Available stock units and active/completed dispatches per hub
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={warehousePerf} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="stockUnits" name="Stock Units" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="dispatches" name="Dispatches" fill="#16A34A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">
            Disaster-Wise Resource Distribution
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Requested supply units and affected citizens by disaster type
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={disasterDistribution} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="disasterType" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="supplyUnits" name="Supply Units" fill="#D97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="people" name="People Affected" fill="#DC2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Warehouse Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">Warehouse Readiness Breakdown</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">Warehouse</th>
                <th className="py-3 px-4">City / Hub</th>
                <th className="py-3 px-4 text-right">Available Stock</th>
                <th className="py-3 px-4 text-right">Low-Stock Alerts</th>
                <th className="py-3 px-4 text-right">Total Dispatches</th>
                <th className="py-3 px-4 text-right">Completed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {warehousePerf.map((w) => (
                <tr key={w.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">{w.name}</td>
                  <td className="py-3 px-4 text-slate-600">{w.city}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{w.stockUnits}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                    {w.lowStockLots}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{w.dispatches}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                    {w.completed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
