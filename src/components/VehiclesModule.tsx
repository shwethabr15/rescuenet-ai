import React, { useState } from 'react';
import { MapPin, Play, Pause, Plus, Truck } from 'lucide-react';
import type { RescueNetState, UserAccount, Vehicle, VehicleStatus } from '../types';
import { api } from '../lib/api';
import { formatRelativeTime, getSeverityTone, StatusText } from './StatusText';

interface VehiclesModuleProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onStateChange: (state: RescueNetState) => void;
  onOpenMap: () => void;
}

const VEHICLE_STATUSES: VehicleStatus[] = [
  'Available',
  'Assigned',
  'On the way',
  'Delivered',
  'Delayed',
];

export function VehiclesModule({
  state,
  currentUser,
  onStateChange,
  onOpenMap,
}: VehiclesModuleProps) {
  const isAdmin = currentUser.role === 'ADMIN';
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState('');
  const [type, setType] = useState('4x4 Relief Truck');
  const [driverName, setDriverName] = useState('');
  const [driverContact, setDriverContact] = useState('');
  const [currentLocationName, setCurrentLocationName] = useState(
    'Bengaluru Central Relief Warehouse'
  );
  const [capacityKg, setCapacityKg] = useState(3000);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Assign request modal-like inline state
  const [assigningVehicle, setAssigningVehicle] = useState<Vehicle | null>(null);
  const [targetRequestId, setTargetRequestId] = useState<string>('');

  const handleToggleSimulation = async () => {
    const res = await api.toggleSimulation(!state.simulatedVehicleMovement);
    onStateChange({
      ...state,
      simulatedVehicleMovement: res.simulatedVehicleMovement,
    });
  };

  const handleCreateVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.createVehicle({
        code,
        type,
        driverName,
        driverContact,
        currentLocationName,
        capacityKg,
      });
      const fresh = await api.getState();
      onStateChange(fresh);
      setShowAdd(false);
      setCode('');
      setDriverName('');
      setMessage('Registered new relief vehicle.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to register vehicle');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (vehicleId: string, status: VehicleStatus) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.updateVehicle(vehicleId, { status });
      onStateChange(res.state);
      setMessage(`Updated ${res.vehicle.code} status to ${status}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignVehicleToRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningVehicle || !targetRequestId) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.approveDispatch(targetRequestId, {
        vehicleId: assigningVehicle.id,
      });
      onStateChange(res.state);
      setMessage(`Assigned ${assigningVehicle.code} to emergency request ${targetRequestId}.`);
      setAssigningVehicle(null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Assignment failed');
    } finally {
      setBusy(false);
    }
  };

  const openRequests = state.requests.filter((r) => r.status !== 'Delivered');

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Vehicle Tracking & Fleet Delivery</h2>
          <p className="text-xs text-slate-500">
            Coordinate fleet capacity, live demo GPS positions, and delivery status updates
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleSimulation}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {state.simulatedVehicleMovement ? (
              <>
                <Pause className="w-3.5 h-3.5 text-amber-600" />
                <span>Demo Movement: Running</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-emerald-600" />
                <span>Demo Movement: Paused</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenMap}
            className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>View Fleet on Map</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Vehicle</span>
            </button>
          )}
        </div>
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          {message}
        </div>
      )}

      {/* Delivery Tracking Panel */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Live Delivery Tracking Panel</h3>
            <p className="text-xs text-slate-500">
              Active and recently completed route dispatches with live ETA
            </p>
          </div>
          <span className="text-xs text-slate-500">
            {state.simulatedVehicleMovement ? 'Auto-moving along route' : 'Simulation paused'}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {state.vehicles
            .filter((v) => v.assignedRequestId || v.status !== 'Available')
            .map((v) => {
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
                <div
                  key={v.id}
                  className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{v.code}</span>
                    <StatusText label={v.status} tone={getSeverityTone(v.status)} />
                  </div>
                  <div className="text-slate-600">
                    <div>
                      <span className="font-semibold text-slate-700">Source:</span>{' '}
                      {v.sourceWarehouseName || 'Central Relief Hub'}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700">Destination:</span>{' '}
                      {v.destinationName || 'Pending'}
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span>
                        <span className="font-semibold text-slate-700">ETA:</span>{' '}
                        <span className="font-mono tabular-nums">
                          {v.status === 'Delivered'
                            ? 'Arrived'
                            : typeof v.etaMinutes === 'number'
                            ? `${v.etaMinutes} min`
                            : '18 min'}
                        </span>
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">{pct}%</span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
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
                </div>
              );
            })}
        </div>
      </div>

      {showAdd && isAdmin && (
        <form
          onSubmit={handleCreateVehicle}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">Register Relief Vehicle</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle Code</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="RN-TRK-06"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="4x4 Relief Truck">4x4 Relief Truck</option>
                <option value="Medical Ambulance">Medical Ambulance</option>
                <option value="Heavy Cargo Van">Heavy Cargo Van</option>
                <option value="Amphibious Boat Carrier">Amphibious Boat Carrier</option>
                <option value="Rapid Supply Pickup">Rapid Supply Pickup</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Driver Name</label>
              <input
                type="text"
                required
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Driver full name"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Current Base</label>
              <input
                type="text"
                value={currentLocationName}
                onChange={(e) => setCurrentLocationName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Capacity (kg)</label>
              <input
                type="number"
                min={500}
                value={capacityKg}
                onChange={(e) => setCapacityKg(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 bg-[#0F172A] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Register Vehicle
            </button>
          </div>
        </form>
      )}

      {assigningVehicle && isAdmin && (
        <form
          onSubmit={handleAssignVehicleToRequest}
          className="bg-white rounded-xl border border-blue-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="text-xs">
            <span className="font-bold text-slate-900">
              Assign {assigningVehicle.code} ({assigningVehicle.driverName})
            </span>{' '}
            to emergency request:
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              required
              value={targetRequestId}
              onChange={(e) => setTargetRequestId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Select open request...</option>
              {openRequests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} — {r.locationName} ({r.urgency})
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy || !targetRequestId}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Approve & Assign
            </button>
            <button
              type="button"
              onClick={() => setAssigningVehicle(null)}
              className="px-2.5 py-2 text-xs text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Fleet Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4">Vehicle ID & Type</th>
                <th className="py-3 px-4">Driver</th>
                <th className="py-3 px-4">Location & Destination</th>
                <th className="py-3 px-4">Capacity / Load</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Delivery Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {state.vehicles.map((v) => {
                const loadPct = Math.min(100, Math.round((v.loadKg / v.capacityKg) * 100));
                return (
                  <tr key={v.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <Truck className="w-4 h-4 text-slate-500 shrink-0" />
                        <span className="font-mono font-bold text-slate-900">{v.code}</span>
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {v.type}
                        {v.isDemo ? ' · Demo' : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{v.driverName}</div>
                      <div className="text-slate-500 font-mono text-[11px]">{v.driverContact}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-800">{v.currentLocationName}</div>
                      <div className="text-slate-500 mt-0.5">
                        {v.destinationName ? (
                          <span>
                            Dest: <strong className="text-slate-700">{v.destinationName}</strong> (
                            {v.assignedRequestId})
                          </span>
                        ) : (
                          'Standby at depot'
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-mono text-slate-800 tabular-nums">
                        {v.loadKg} / {v.capacityKg} kg ({loadPct}%)
                      </div>
                      <div className="w-28 h-1.5 bg-slate-200 rounded-full mt-1 overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full"
                          style={{ width: `${loadPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusText label={v.status} tone={getSeverityTone(v.status)} />
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {formatRelativeTime(v.lastUpdated)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <select
                          aria-label={`Update status for ${v.code}`}
                          value={v.status}
                          disabled={busy}
                          onChange={(e) =>
                            handleStatusChange(v.id, e.target.value as VehicleStatus)
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {VEHICLE_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setAssigningVehicle(v);
                              setTargetRequestId(openRequests[0]?.id ?? '');
                            }}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            Assign
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
