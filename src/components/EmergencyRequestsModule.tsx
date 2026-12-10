import React, { useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  MapPin,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import {
  SUPPLY_CATEGORIES,
  type DisasterType,
  type EmergencyRequest,
  type RequestedSupplyItem,
  type RescueNetState,
  type SupplyCategory,
  type UrgencyLevel,
  type UserAccount,
} from '../types';
import { api } from '../lib/api';
import { sortRequestsByPriority } from '../lib/priority';
import { formatRelativeTime, getSeverityTone, StatusText } from './StatusText';

interface EmergencyRequestsModuleProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onStateChange: (state: RescueNetState) => void;
  onViewRouteOnMap: (requestId: string) => void;
}

const LOCATION_PRESETS = [
  { label: 'Bellandur Lake Camp, Bengaluru', lat: 12.9275, lng: 77.6761 },
  { label: 'HSR Layout Sector 2, Bengaluru', lat: 12.9121, lng: 77.6446 },
  { label: 'Ullal Coast, Mangaluru', lat: 12.8156, lng: 74.8615 },
  { label: 'Madikeri Relief Shelter, Kodagu', lat: 12.4244, lng: 75.7382 },
  { label: 'Nanjangud Ward, Mysuru', lat: 12.1197, lng: 76.6808 },
];

export function EmergencyRequestsModule({
  state,
  currentUser,
  onStateChange,
  onViewRouteOnMap,
}: EmergencyRequestsModuleProps) {
  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | UrgencyLevel>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EmergencyRequest['status']>('ALL');
  const [selectedId, setSelectedId] = useState<string>(state.requests[0]?.id ?? '');
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state
  const [requesterName, setRequesterName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [locationName, setLocationName] = useState('Whitefield Flood Zone, Bengaluru');
  const [lat, setLat] = useState(12.9698);
  const [lng, setLng] = useState(77.75);
  const [disasterType, setDisasterType] = useState<DisasterType>('Flood');
  const [peopleAffected, setPeopleAffected] = useState(120);
  const [urgency, setUrgency] = useState<UrgencyLevel>('Critical');
  const [description, setDescription] = useState('');
  const [supplyCategory, setSupplyCategory] = useState<SupplyCategory>('Drinking water');
  const [supplyQty, setSupplyQty] = useState(60);
  const [requiredSupplies, setRequiredSupplies] = useState<RequestedSupplyItem[]>([
    { category: 'Drinking water', quantity: 60 },
    { category: 'Food packets', quantity: 40 },
  ]);

  // Dispatch approval override state
  const [overrideWhId, setOverrideWhId] = useState('');
  const [overrideVehId, setOverrideVehId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const filteredRequests = sortRequestsByPriority(
    state.requests.filter((r) => {
      const matchesSearch =
        !search.trim() ||
        r.id.toLowerCase().includes(search.toLowerCase()) ||
        r.locationName.toLowerCase().includes(search.toLowerCase()) ||
        r.requesterName.toLowerCase().includes(search.toLowerCase());
      const matchesUrgency = urgencyFilter === 'ALL' || r.urgency === urgencyFilter;
      const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
      return matchesSearch && matchesUrgency && matchesStatus;
    })
  );

  const selectedRequest =
    state.requests.find((r) => r.id === selectedId) ?? filteredRequests[0] ?? null;

  const handleAddSupplyLine = () => {
    if (supplyQty <= 0) return;
    setRequiredSupplies((prev) => {
      const existing = prev.find((p) => p.category === supplyCategory);
      if (existing) {
        return prev.map((p) =>
          p.category === supplyCategory ? { ...p, quantity: p.quantity + supplyQty } : p
        );
      }
      return [...prev, { category: supplyCategory, quantity: supplyQty }];
    });
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!requesterName.trim() || !contactNumber.trim() || !locationName.trim() || requiredSupplies.length === 0) {
      setFeedback({ type: 'error', text: 'Please fill requester details, location, and at least one supply.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createRequest({
        requesterName,
        contactNumber,
        locationName,
        lat,
        lng,
        disasterType,
        peopleAffected,
        requiredSupplies,
        description,
        urgency,
      });
      onStateChange(res.state);
      setSelectedId(res.request.id);
      setShowCreateForm(false);
      setRequesterName('');
      setContactNumber('');
      setDescription('');
      if (res.geminiError) {
        setFeedback({
          type: 'error',
          text: `Request ${res.request.id} saved with deterministic logistics plan, but Gemini AI returned: ${res.geminiError}`,
        });
      } else {
        setFeedback({
          type: 'info',
          text: `Request ${res.request.id} submitted. 5-Agent AI workflow generated a dispatch proposal awaiting Admin approval.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to create request',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunAgents = async (id: string) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.runRequestAgents(id);
      onStateChange(res.state);
      if (res.geminiError) {
        setFeedback({
          type: 'error',
          text: `Logistics proposal refreshed (deterministic fallback). Gemini AI notice: ${res.geminiError}`,
        });
      } else {
        setFeedback({
          type: 'info',
          text: `Coordinated 5-Agent Gemini AI proposal refreshed for ${id}.`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to run agents' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleApproveDispatch = async (reqItem: EmergencyRequest) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.approveDispatch(reqItem.id, {
        warehouseId: overrideWhId || reqItem.workflowProposal?.supplyCheck.warehouseId,
        vehicleId: overrideVehId || reqItem.workflowProposal?.deliveryProposal.vehicleId,
      });
      onStateChange(res.state);
      setFeedback({
        type: 'info',
        text: `Approved & dispatched ${reqItem.id}. Deducted: ${
          res.deductedSummary?.join(', ') || 'allocated warehouse stock'
        }. Vehicle is now en route.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Dispatch failed' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRunSimulation = async () => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.runSimulation();
      onStateChange(res.state);
      setSelectedId(res.request.id);
      setFeedback({
        type: res.geminiError ? 'error' : 'info',
        text: res.geminiError
          ? `Simulated critical request ${res.request.id} created via 5-Agent logistics engine (${res.geminiError}).`
          : `Simulated critical request ${res.request.id} created. All 5 AI agents collaborated on the response proposal.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Simulation failed' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleStatusUpdate = async (id: string, status: EmergencyRequest['status']) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.updateRequestStatus(id, status);
      onStateChange(res.state);
      setFeedback({ type: 'info', text: `Request ${id} updated to ${status}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Status update failed' });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Emergency Request Intake & Dispatch</h2>
          <p className="text-xs text-slate-500">
            Critical requests pinned at top · 5-Agent AI collaboration runs on every submission
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={actionBusy}
            onClick={handleRunSimulation}
            className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run Emergency Simulation</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showCreateForm ? 'Close Request Form' : 'Submit Emergency Request'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* New Emergency Request Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateRequest}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">New Emergency Relief Request</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Requester Name
              </label>
              <input
                type="text"
                required
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="Full name / camp coordinator"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Contact Number
              </label>
              <input
                type="text"
                required
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="+91-98XXX-XXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Disaster Type
              </label>
              <select
                value={disasterType}
                onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="Flood">Flood</option>
                <option value="Cyclone">Cyclone</option>
                <option value="Landslide">Landslide</option>
                <option value="Earthquake">Earthquake</option>
                <option value="Severe Storm">Severe Storm</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reported Urgency Level
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Location Name (or choose preset)
              </label>
              <input
                type="text"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg mb-1.5"
              />
              <div className="flex flex-wrap gap-1.5">
                {LOCATION_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setLocationName(p.label);
                      setLat(p.lat);
                      setLng(p.lng);
                    }}
                    className="text-[11px] text-blue-700 hover:underline cursor-pointer"
                  >
                    {p.label.split(',')[0]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Latitude / Longitude
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.0001"
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={lng}
                  onChange={(e) => setLng(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                People Affected
              </label>
              <input
                type="number"
                min={1}
                required
                value={peopleAffected}
                onChange={(e) => setPeopleAffected(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Required Supplies
              </label>
              <div className="flex items-center gap-2 mb-2">
                <select
                  value={supplyCategory}
                  onChange={(e) => setSupplyCategory(e.target.value as SupplyCategory)}
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {SUPPLY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={supplyQty}
                  onChange={(e) => setSupplyQty(Number(e.target.value))}
                  className="w-24 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleAddSupplyLine}
                  className="px-3 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Add
                </button>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg px-3">
                {requiredSupplies.map((s) => (
                  <div key={s.category} className="py-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {s.category} — <span className="font-mono">{s.quantity} units</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRequiredSupplies((prev) =>
                          prev.filter((item) => item.category !== s.category)
                        )
                      }
                      className="text-red-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Emergency Description & Access Notes
              </label>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe road access conditions, medical priorities, shelter capacity..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? 'Running 4-Agent AI Workflow...'
                : 'Submit & Run AI Coordination'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by request ID, location, or requester..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value as 'ALL' | UrgencyLevel)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Urgencies</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'ALL' | EmergencyRequest['status'])
            }
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="Submitted">Submitted</option>
            <option value="Under Review">Under Review</option>
            <option value="Approved">Approved</option>
            <option value="Assigned">Assigned</option>
            <option value="In Transit">In Transit</option>
            <option value="Delivered">Delivered</option>
          </select>
        </div>
      </div>

      {/* Master-Detail Requests List + AI Coordinated Workflow Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">ID & Urgency</th>
                  <th className="py-3 px-4">Location & Affected</th>
                  <th className="py-3 px-4">Supplies</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRequests.map((req) => {
                  const active = selectedRequest?.id === req.id;
                  const isCritical = req.urgency === 'Critical' && req.status !== 'Delivered';
                  return (
                    <tr
                      key={req.id}
                      onClick={() => setSelectedId(req.id)}
                      className={`cursor-pointer transition-colors ${
                        active
                          ? 'bg-blue-50/80'
                          : isCritical
                          ? 'bg-red-50/55 hover:bg-red-50'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-semibold text-slate-900">{req.id}</div>
                        <div className="mt-1">
                          <StatusText label={req.urgency} tone={getSeverityTone(req.urgency)} />
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-slate-900">{req.locationName}</div>
                        <div className="text-slate-500 mt-0.5">
                          {req.disasterType} · <span className="tabular-nums">{req.peopleAffected}</span> people ·{' '}
                          {formatRelativeTime(req.createdAt)}
                          {req.isDemo ? ' · Demo' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top text-slate-600">
                        {req.requiredSupplies
                          .map((s) => `${s.quantity} ${s.category}`)
                          .join(', ')}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <StatusText label={req.status} tone={getSeverityTone(req.status)} />
                      </td>
                    </tr>
                  );
                })}
                {filteredRequests.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      No emergency requests match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Request Details + 4-Agent Workflow Proposal */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          {!selectedRequest ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Select a request to inspect details and AI agent coordination.
            </p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                    <span className="font-mono font-semibold text-slate-800">{selectedRequest.id}</span>
                    <span>·</span>
                    <StatusText
                      label={selectedRequest.urgency}
                      tone={getSeverityTone(selectedRequest.urgency)}
                    />
                    <span>·</span>
                    <StatusText
                      label={selectedRequest.status}
                      tone={getSeverityTone(selectedRequest.status)}
                    />
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedRequest.locationName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onViewRouteOnMap(selectedRequest.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Map</span>
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {selectedRequest.description}
              </p>

              <div className="text-xs text-slate-600 space-y-1 border-t border-slate-100 pt-3">
                <div>
                  <span className="font-semibold text-slate-800">Requester:</span>{' '}
                  {selectedRequest.requesterName} ({selectedRequest.contactNumber})
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Requested Items:</span>{' '}
                  {selectedRequest.requiredSupplies
                    .map((s) => `${s.quantity} ${s.category}`)
                    .join(' · ')}
                </div>
              </div>

              {/* Coordinated 4-Agent Workflow Section */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <Bot className="w-4 h-4 text-blue-600" />
                    <span>Coordinated Multi-Agent Proposal</span>
                  </div>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleRunAgents(selectedRequest.id)}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    {selectedRequest.workflowProposal ? 'Re-run AI Agents' : 'Run AI Coordination'}
                  </button>
                </div>

                {!selectedRequest.workflowProposal ? (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    Click <strong>Run AI Coordination</strong> to evaluate urgency, check warehouse inventory, compute OSRM/fallback routing, and propose a vehicle assignment.
                  </div>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <div className="text-[11px] text-slate-500">
                      Source: {selectedRequest.workflowProposal.poweredBy} ·{' '}
                      {selectedRequest.workflowProposal.approvalStatus}
                    </div>

                    {selectedRequest.workflowProposal.weatherAssessment && (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="font-semibold text-slate-900">
                          1. Weather Intelligence Agent
                        </div>
                        <p className="text-slate-600 mt-0.5">
                          {selectedRequest.workflowProposal.weatherAssessment.agentSummary}
                        </p>
                      </div>
                    )}

                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="font-semibold text-slate-900">
                        2. Emergency Request Agent
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        {selectedRequest.workflowProposal.urgencyAssessment.agentSummary}
                      </p>
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="font-semibold text-slate-900">
                        3. Supply Management Agent ({selectedRequest.workflowProposal.supplyCheck.warehouseName})
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        {selectedRequest.workflowProposal.supplyCheck.agentSummary}
                      </p>
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="font-semibold text-slate-900">
                        4. Route Optimization Agent ({selectedRequest.workflowProposal.routePlan.distanceKm} km ·{' '}
                        {selectedRequest.workflowProposal.routePlan.etaMinutes} min)
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        {selectedRequest.workflowProposal.routePlan.agentSummary}
                      </p>
                      <p className="text-amber-700 mt-1">
                        {selectedRequest.workflowProposal.routePlan.safetyNote}
                      </p>
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="font-semibold text-slate-900">
                        5. Delivery Coordination Agent ({selectedRequest.workflowProposal.deliveryProposal.vehicleCode})
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        {selectedRequest.workflowProposal.deliveryProposal.agentSummary}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Role-Based Approval & Dispatch Actions */}
              {selectedRequest.status !== 'Delivered' && (
                <div className="border-t border-slate-200 pt-4 space-y-3">
                  {currentUser.role === 'ADMIN' &&
                    selectedRequest.status !== 'Assigned' &&
                    selectedRequest.status !== 'In Transit' && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
                          <span>Administrator Dispatch Approval</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={
                              overrideWhId ||
                              selectedRequest.workflowProposal?.supplyCheck.warehouseId ||
                              state.warehouses[0]?.id
                            }
                            onChange={(e) => setOverrideWhId(e.target.value)}
                            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            {state.warehouses.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={
                              overrideVehId ||
                              selectedRequest.workflowProposal?.deliveryProposal.vehicleId ||
                              state.vehicles.find((v) => v.status === 'Available')?.id ||
                              state.vehicles[0]?.id
                            }
                            onChange={(e) => setOverrideVehId(e.target.value)}
                            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            {state.vehicles.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.code} ({v.status})
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleApproveDispatch(selectedRequest)}
                          className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Approve & Dispatch Supplies + Vehicle</span>
                        </button>
                      </div>
                    )}

                  {currentUser.role !== 'ADMIN' &&
                    (selectedRequest.status === 'Submitted' ||
                      selectedRequest.status === 'Under Review') && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                        Administrator approval is required before dispatching real-world supplies and vehicles.
                      </p>
                    )}

                  {(selectedRequest.status === 'Assigned' ||
                    selectedRequest.status === 'Approved' ||
                    selectedRequest.status === 'In Transit') && (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedRequest.status !== 'In Transit' && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleStatusUpdate(selectedRequest.id, 'In Transit')}
                          className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>Mark In Transit</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleStatusUpdate(selectedRequest.id, 'Delivered')}
                        className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Confirm Delivered</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
