import React, { useState } from 'react';
import {
  AlertCircle,
  Bot,
  CloudRain,
  Droplets,
  Plus,
  RefreshCw,
  Thermometer,
  Wind,
} from 'lucide-react';
import type {
  Disaster,
  DisasterSeverity,
  DisasterType,
  RescueNetState,
  UserAccount,
} from '../types';
import { api } from '../lib/api';
import { formatRelativeTime, getSeverityTone, StatusText } from './StatusText';

interface DisasterWeatherModuleProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onRefreshState: () => Promise<void>;
  onStateChange: (state: RescueNetState) => void;
}

export function DisasterWeatherModule({
  state,
  currentUser,
  onRefreshState,
  onStateChange,
}: DisasterWeatherModuleProps) {
  const isAdmin = currentUser.role === 'ADMIN';
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DisasterType>('Flood');
  const [region, setRegion] = useState('');
  const [severity, setSeverity] = useState<DisasterSeverity>('High');
  const [peopleAffected, setPeopleAffected] = useState(500);
  const [lat, setLat] = useState(12.9716);
  const [lng, setLng] = useState(77.5946);
  const [description, setDescription] = useState('');

  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiRiskReport, setAiRiskReport] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAddDisaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createDisaster({
        title,
        type,
        region,
        severity,
        peopleAffected,
        lat,
        lng,
        description,
      });
      setShowAdd(false);
      setTitle('');
      setRegion('');
      setDescription('');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create disaster report');
    }
  };

  const handleUpdateSeverity = async (d: Disaster, newSeverity: DisasterSeverity) => {
    try {
      await api.updateDisaster(d.id, { severity: newSeverity });
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update severity');
    }
  };

  const handleUpdateStatus = async (d: Disaster, newStatus: Disaster['status']) => {
    try {
      await api.updateDisaster(d.id, { status: newStatus });
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleFetchLiveWeather = async (id: string) => {
    setRefreshingId(id);
    setError(null);
    try {
      await api.refreshDisasterWeather(id);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Live weather fetch failed');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleGenerateAiSummary = async () => {
    setAiLoading(true);
    setError(null);
    try {
      const res = await api.analyzeWeatherRisk();
      setAiRiskReport(res.analysis);
      onStateChange({ ...state, agents: res.agents });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini risk analysis failed');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Disaster & Weather Monitoring
          </h2>
          <p className="text-xs text-slate-500">
            Simulated demo weather feeds can be refreshed with live Open-Meteo telemetry per zone
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={aiLoading}
            onClick={handleGenerateAiSummary}
            className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Bot className="w-4 h-4" />
            <span>
              {aiLoading ? 'Analyzing Weather Risks...' : 'Generate Gemini Risk Summary'}
            </span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Disaster Report</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {aiRiskReport && (
        <div className="bg-white rounded-xl border border-blue-200 p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Bot className="w-4 h-4 text-blue-600" />
              <span>Gemini Weather Intelligence Risk Assessment</span>
            </div>
            <button
              type="button"
              onClick={() => setAiRiskReport(null)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
            {aiRiskReport}
          </div>
        </div>
      )}

      {showAdd && isAdmin && (
        <form
          onSubmit={handleAddDisaster}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">Report New Disaster Event</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Incident Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. River Basin Flood Alert in Shivamogga"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as DisasterType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Flood">Flood</option>
                <option value="Cyclone">Cyclone</option>
                <option value="Landslide">Landslide</option>
                <option value="Earthquake">Earthquake</option>
                <option value="Severe Storm">Severe Storm</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as DisasterSeverity)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Low">Low</option>
                <option value="Moderate">Moderate</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Affected Region
              </label>
              <input
                type="text"
                required
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="City / District / Taluk"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                People Affected
              </label>
              <input
                type="number"
                min={1}
                value={peopleAffected}
                onChange={(e) => setPeopleAffected(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Coords (Lat / Lng)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  step="0.0001"
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  className="w-full px-2 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={lng}
                  onChange={(e) => setLng(Number(e.target.value))}
                  className="w-full px-2 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Situation Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-2 text-xs text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-red-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Publish Disaster Alert
            </button>
          </div>
        </form>
      )}

      {/* Disaster & Weather Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {state.disasters.map((d) => (
          <div
            key={d.id}
            className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                    <StatusText label={d.severity} tone={getSeverityTone(d.severity)} />
                    <span>·</span>
                    <StatusText label={d.status} tone={getSeverityTone(d.status)} />
                    <span>·</span>
                    <span>{d.type}</span>
                    {d.isDemo && (
                      <>
                        <span>·</span>
                        <span>Demo Incident</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{d.title}</h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {d.region} · <span className="tabular-nums font-semibold text-slate-700">{d.peopleAffected.toLocaleString()}</span> people affected
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">{d.description}</p>

              {/* Weather Telemetry Grid */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">{d.weather.alertLabel}</span>
                  <span className="text-[11px] font-medium text-slate-500">
                    {d.weather.source} · {formatRelativeTime(d.weather.updatedAt)}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-xs pt-1">
                  <div className="flex items-center gap-1.5">
                    <Thermometer className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-mono font-semibold tabular-nums">{d.weather.tempC}°C</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CloudRain className="w-3.5 h-3.5 text-blue-600" />
                    <span className="font-mono font-semibold tabular-nums">{d.weather.rainfallMm} mm</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Wind className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-mono font-semibold tabular-nums">{d.weather.windKmh} km/h</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Droplets className="w-3.5 h-3.5 text-blue-500" />
                    <span className="font-mono font-semibold tabular-nums">{d.weather.humidityPct}%</span>
                  </div>
                </div>
                <div className="text-[11px] text-slate-600">
                  Flood & Hazard Risk Index: <strong className="text-slate-900">{d.weather.floodRiskIndex}</strong>
                </div>
              </div>

              {d.aiRiskSummary && (
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Preparedness Note:</span>{' '}
                  {d.aiRiskSummary}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={refreshingId === d.id}
                onClick={() => handleFetchLiveWeather(d.id)}
                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingId === d.id ? 'animate-spin' : ''}`}
                />
                <span>Fetch Live Open-Meteo Weather</span>
              </button>

              {isAdmin && (
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Severity for ${d.title}`}
                    value={d.severity}
                    onChange={(e) =>
                      handleUpdateSeverity(d, e.target.value as DisasterSeverity)
                    }
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Low">Low</option>
                    <option value="Moderate">Moderate</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                  <select
                    aria-label={`Status for ${d.title}`}
                    value={d.status}
                    onChange={(e) =>
                      handleUpdateStatus(d, e.target.value as Disaster['status'])
                    }
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Monitoring">Monitoring</option>
                    <option value="Contained">Contained</option>
                  </select>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
