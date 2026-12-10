import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Crosshair,
  Globe,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Route,
  ShieldAlert,
} from 'lucide-react';
import type { RescueNetState, UserAccount, Vehicle } from '../types';
import { api } from '../lib/api';
import { sortRequestsByPriority } from '../lib/priority';
import { getSeverityTone, StatusText } from './StatusText';

interface InteractiveMapModuleProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onStateChange: (state: RescueNetState) => void;
  initialSelectedRequestId?: string | null;
}

interface ActiveRouteInfo {
  requestId: string;
  originName: string;
  destinationName: string;
  distanceKm: number;
  etaMinutes: number;
  routeType: 'OSRM Live Route' | 'Simulated Direct Corridor (Unverified)';
  safetyNote: string;
  coordinates: [number, number][];
}

interface RecommendedRouteResult {
  requestId: string;
  recommendedWarehouse: { id: string; name: string; city: string };
  recommendedVehicle: Vehicle | null;
  shortageWarning?: string;
  straightLineKm: number;
  reason: string;
}

interface InspectedMarker {
  kind: string;
  title: string;
  subtitle: string;
  details: string[];
}

function makeDotIcon(color: string, label: string, size = 14, isCritical = false) {
  return L.divIcon({
    className: 'custom-map-pin',
    html: `<div style="position:relative;width:${size}px;height:${size}px;">
      ${
        isCritical
          ? `<span class="critical-pin-halo" style="position:absolute;inset:-4px;border-radius:9999px;border:2px solid #DC2626;background:rgba(220,38,38,0.22);pointer-events:none;"></span>`
          : ''
      }
      <span style="position:relative;display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.45);"></span>
      ${
        label
          ? `<span style="position:absolute;left:${size + 5}px;top:50%;transform:translateY(-50%);background:${
              isCritical ? '#B91C1C' : 'rgba(15,23,42,0.9)'
            };color:#ffffff;font-size:10px;font-weight:600;padding:1px 5px;border-radius:4px;white-space:nowrap;pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,0.3);">${label}</span>`
          : ''
      }
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function InteractiveMapModule({
  state,
  currentUser,
  onStateChange,
  initialSelectedRequestId,
}: InteractiveMapModuleProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const vehicleTrackLayerRef = useRef<L.LayerGroup | null>(null);

  const [layers, setLayers] = useState({
    disasters: true,
    warehouses: true,
    facilities: true,
    vehicles: true,
    requests: true,
  });

  const prioritizedRequests = sortRequestsByPriority(state.requests);

  const [selectedRequestId, setSelectedRequestId] = useState<string>(
    initialSelectedRequestId || prioritizedRequests[0]?.id || ''
  );
  const [selectedOriginWarehouseId, setSelectedOriginWarehouseId] = useState<string>(
    state.warehouses[0]?.id || ''
  );
  const [routeInfo, setRouteInfo] = useState<ActiveRouteInfo | null>(null);
  const [recommendation, setRecommendation] = useState<RecommendedRouteResult | null>(null);
  const [inspectedMarker, setInspectedMarker] = useState<InspectedMarker | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [aiOptLoading, setAiOptLoading] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [dispatchFeedback, setDispatchFeedback] = useState<string | null>(null);
  const [tileStatus, setTileStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [zoomLevel, setZoomLevel] = useState<number>(11);

  useEffect(() => {
    if (initialSelectedRequestId) {
      setSelectedRequestId(initialSelectedRequestId);
    }
  }, [initialSelectedRequestId]);

  // Initialize Leaflet map cleanly on mount and keep size synchronized
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [12.95, 77.61],
      zoom: 11,
      minZoom: 4,
      maxZoom: 18,
      zoomControl: true,
    });

    const osmTiles = L.tileLayer('/api/tiles/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
      tileSize: 256,
    });

    osmTiles.on('load', () => setTileStatus('loaded'));
    osmTiles.on('tileerror', () => setTileStatus('error'));
    osmTiles.addTo(map);

    map.on('zoomend', () => {
      setZoomLevel(map.getZoom());
    });

    vehicleTrackLayerRef.current = L.layerGroup().addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const rafId = requestAnimationFrame(() => {
      map.invalidateSize({ animate: false });
    });
    const timerId = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 250);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
      routeLayerRef.current = null;
      vehicleTrackLayerRef.current = null;
    };
  }, []);

  // Render map markers & active vehicle route tracks whenever state or layer checkboxes change
  useEffect(() => {
    const group = layerGroupRef.current;
    const trackGroup = vehicleTrackLayerRef.current;
    if (!group || !trackGroup) return;
    group.clearLayers();
    trackGroup.clearLayers();

    if (layers.disasters) {
      for (const dis of state.disasters) {
        const isCritical = dis.severity === 'Critical';
        const color = isCritical
          ? '#DC2626'
          : dis.severity === 'High'
          ? '#D97706'
          : '#EAB308';
        const circle = L.circle([dis.lat, dis.lng], {
          radius: dis.radiusMeters,
          color,
          fillColor: color,
          fillOpacity: isCritical ? 0.2 : 0.14,
          weight: 2,
        }).bindPopup(
          `<div style="min-width:210px">
            <strong>${dis.title}</strong><br/>
            <span style="color:${color};font-weight:600">${dis.severity} ${dis.type}</span> · ${dis.peopleAffected.toLocaleString()} affected<br/>
            <small>${dis.weather.alertLabel} (${dis.weather.source})</small>
          </div>`
        );
        circle.on('click', () =>
          setInspectedMarker({
            kind: 'Disaster Zone',
            title: dis.title,
            subtitle: `${dis.severity} ${dis.type} · ${dis.region}`,
            details: [
              `People Affected: ${dis.peopleAffected.toLocaleString()}`,
              `Weather: ${dis.weather.tempC}°C · ${dis.weather.rainfallMm}mm rain · ${dis.weather.windKmh} km/h wind`,
              `Alert: ${dis.weather.alertLabel} (${dis.weather.source})`,
            ],
          })
        );
        circle.addTo(group);

        const marker = L.marker([dis.lat, dis.lng], {
          icon: makeDotIcon(color, `${dis.type} Zone`, 14, isCritical),
        }).bindPopup(
          `<div><strong>${dis.title}</strong><br/>${dis.region}<br/>Severity: ${dis.severity} · ${dis.peopleAffected.toLocaleString()} affected<br/><small>${dis.weather.tempC}°C · ${dis.weather.rainfallMm}mm rain</small></div>`
        );
        marker.on('click', () =>
          setInspectedMarker({
            kind: 'Disaster Zone',
            title: dis.title,
            subtitle: `${dis.severity} ${dis.type} · ${dis.region}`,
            details: [
              `People Affected: ${dis.peopleAffected.toLocaleString()}`,
              `Weather: ${dis.weather.tempC}°C · ${dis.weather.rainfallMm}mm rain`,
              dis.description,
            ],
          })
        );
        marker.addTo(group);
      }
    }

    if (layers.warehouses) {
      for (const wh of state.warehouses) {
        const whItems = state.inventory.filter((i) => i.warehouseId === wh.id);
        const totalStock = whItems.reduce((s, i) => s + i.quantity, 0);
        const marker = L.marker([wh.lat, wh.lng], {
          icon: makeDotIcon('#2563EB', wh.name.split(' ')[0] + ' Hub', 15),
        }).bindPopup(
          `<div><strong>${wh.name}</strong><br/>${wh.city}<br/>Total Stock: <strong>${totalStock} units</strong> across ${whItems.length} lots<br/>Org: ${wh.managerOrg}<br/>Contact: ${wh.contact}</div>`
        );
        marker.on('click', () =>
          setInspectedMarker({
            kind: 'Relief Warehouse',
            title: wh.name,
            subtitle: `${wh.city} · ${wh.managerOrg}`,
            details: [
              `Available Stock: ${totalStock} units (${whItems.length} supply lines)`,
              ...whItems.slice(0, 4).map((i) => `${i.category}: ${i.quantity} ${i.unit}`),
              `Contact: ${wh.contact}`,
            ],
          })
        );
        marker.addTo(group);
      }
    }

    if (layers.facilities) {
      for (const fac of state.facilities) {
        const color = fac.kind === 'Hospital' ? '#7C3AED' : '#0D9488';
        const marker = L.marker([fac.lat, fac.lng], {
          icon: makeDotIcon(color, fac.name.split(' ')[0] + ' ' + fac.kind, 13),
        }).bindPopup(
          `<div><strong>${fac.name}</strong><br/>${fac.kind} · ${fac.city}<br/>Occupancy: ${fac.occupancy}/${fac.capacity}<br/>Contact: ${fac.contact}</div>`
        );
        marker.on('click', () =>
          setInspectedMarker({
            kind: fac.kind,
            title: fac.name,
            subtitle: `${fac.city} · Emergency ${fac.kind}`,
            details: [
              `Occupancy: ${fac.occupancy} / ${fac.capacity} capacity`,
              `Available Capacity: ${Math.max(0, fac.capacity - fac.occupancy)} beds/slots`,
              `Contact: ${fac.contact}`,
            ],
          })
        );
        marker.addTo(group);
      }
    }

    if (layers.vehicles) {
      for (const veh of state.vehicles) {
        // Draw active route polyline for moving/assigned vehicles
        if (
          (veh.status === 'On the way' || veh.status === 'Delayed' || veh.status === 'Assigned') &&
          veh.routeCoordinates &&
          veh.routeCoordinates.length >= 2
        ) {
          L.polyline(veh.routeCoordinates, {
            color: veh.status === 'Delayed' ? '#DC2626' : '#0284C7',
            weight: 3,
            dashArray: '6 6',
            opacity: 0.65,
          }).addTo(trackGroup);
        }

        const color =
          veh.status === 'Delayed'
            ? '#DC2626'
            : veh.status === 'Available'
            ? '#16A34A'
            : '#0284C7';
        const marker = L.marker([veh.lat, veh.lng], {
          icon: makeDotIcon(color, `${veh.code} (${veh.status})`, 14),
        }).bindPopup(
          `<div><strong>${veh.code} — ${veh.type}</strong><br/>Driver: ${veh.driverName} (${veh.driverContact})<br/>Status: <strong>${veh.status}</strong>${
            typeof veh.etaMinutes === 'number' && veh.status !== 'Available' && veh.status !== 'Delivered'
              ? ` · ETA ${veh.etaMinutes} min`
              : ''
          }<br/>Source: ${veh.sourceWarehouseName || 'Base Depot'}<br/>Location: ${veh.currentLocationName}${
            veh.destinationName ? `<br/>Dest: ${veh.destinationName}` : ''
          }</div>`
        );
        marker.on('click', () =>
          setInspectedMarker({
            kind: 'Relief Vehicle',
            title: `${veh.code} — ${veh.type}`,
            subtitle: `Driver: ${veh.driverName} · Status: ${veh.status}`,
            details: [
              `Current Location: ${veh.currentLocationName}`,
              `Source Hub: ${veh.sourceWarehouseName || 'Base Depot'}`,
              `Destination: ${veh.destinationName || 'Standby'}`,
              `ETA: ${
                typeof veh.etaMinutes === 'number' && veh.status !== 'Delivered'
                  ? `${veh.etaMinutes} mins`
                  : veh.status === 'Delivered'
                  ? 'Arrived'
                  : 'Standby'
              } · Load: ${veh.loadKg}/${veh.capacityKg} kg`,
            ],
          })
        );
        marker.addTo(group);
      }
    }

    if (layers.requests) {
      for (const req of state.requests) {
        if (req.status === 'Delivered') continue;
        const isCritical = req.urgency === 'Critical';
        const color = isCritical
          ? '#DC2626'
          : req.urgency === 'High'
          ? '#EA580C'
          : '#475569';
        const marker = L.marker([req.lat, req.lng], {
          icon: makeDotIcon(color, `${req.id} (${req.urgency})`, isCritical ? 16 : 13, isCritical),
        });
        marker.bindPopup(
          `<div><strong>${req.id}: ${req.locationName}</strong><br/>Urgency: <strong style="color:${color}">${req.urgency}</strong> · ${req.peopleAffected} people<br/>Status: ${req.status}<br/>Needs: ${req.requiredSupplies
            .map((s) => `${s.quantity} ${s.category}`)
            .join(', ')}</div>`
        );
        marker.on('click', () => {
          setSelectedRequestId(req.id);
          setInspectedMarker({
            kind: `${req.urgency} Emergency Request`,
            title: `${req.id} — ${req.locationName}`,
            subtitle: `${req.disasterType} · ${req.peopleAffected} people affected · ${req.status}`,
            details: [
              `Requester: ${req.requesterName} (${req.contactNumber})`,
              `Needs: ${req.requiredSupplies.map((s) => `${s.quantity} ${s.category}`).join(', ')}`,
              req.description,
            ],
          });
        });
        marker.addTo(group);
      }
    }
  }, [state, layers]);

  // Calculate & draw route for selected request
  const handleCalculateRoute = async (
    reqId = selectedRequestId,
    whId = selectedOriginWarehouseId
  ) => {
    const reqItem = state.requests.find((r) => r.id === reqId);
    if (!reqItem) return;
    const preferredWhId =
      whId ||
      reqItem.assignedWarehouseId ||
      reqItem.workflowProposal?.supplyCheck.warehouseId ||
      state.warehouses[0]?.id;
    const wh = state.warehouses.find((w) => w.id === preferredWhId) || state.warehouses[0];
    if (!wh) return;

    setRouteLoading(true);
    try {
      const result = await api.fetchRoute(wh.lat, wh.lng, reqItem.lat, reqItem.lng);
      setRouteInfo({
        requestId: reqItem.id,
        originName: wh.name,
        destinationName: reqItem.locationName,
        ...result,
      });

      const rGroup = routeLayerRef.current;
      const map = mapInstanceRef.current;
      if (rGroup && map) {
        rGroup.clearLayers();
        const isLive = result.routeType === 'OSRM Live Route';
        const polyline = L.polyline(result.coordinates, {
          color: isLive ? '#2563EB' : '#D97706',
          weight: 5,
          dashArray: isLive ? undefined : '8 8',
          opacity: 0.9,
        }).addTo(rGroup);
        map.invalidateSize({ animate: false });
        map.fitBounds(polyline.getBounds(), { padding: [50, 50], maxZoom: 13 });
      }
    } catch (err) {
      console.warn('Route calculation unavailable:', err);
    } finally {
      setRouteLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRequestId) {
      const req = state.requests.find((r) => r.id === selectedRequestId);
      const targetWh =
        req?.assignedWarehouseId ||
        req?.workflowProposal?.supplyCheck.warehouseId ||
        selectedOriginWarehouseId;
      if (targetWh && targetWh !== selectedOriginWarehouseId) {
        setSelectedOriginWarehouseId(targetWh);
      }
      handleCalculateRoute(selectedRequestId, targetWh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRequestId]);

  const handleAiRecommendRoute = async () => {
    if (!selectedRequestId) return;
    setAiOptLoading(true);
    setDispatchFeedback(null);
    try {
      const res = await api.recommendRoute(selectedRequestId);
      setRecommendation(res);
      setSelectedOriginWarehouseId(res.recommendedWarehouse.id);
      setRouteInfo({
        requestId: res.requestId,
        originName: res.recommendedWarehouse.name,
        destinationName: selectedRequest?.locationName || '',
        ...res.route,
      });

      const rGroup = routeLayerRef.current;
      const map = mapInstanceRef.current;
      if (rGroup && map) {
        rGroup.clearLayers();
        const isLive = res.route.routeType === 'OSRM Live Route';
        const polyline = L.polyline(res.route.coordinates, {
          color: isLive ? '#2563EB' : '#D97706',
          weight: 5,
          dashArray: isLive ? undefined : '8 8',
          opacity: 0.95,
        }).addTo(rGroup);
        map.invalidateSize({ animate: false });
        map.fitBounds(polyline.getBounds(), { padding: [50, 50], maxZoom: 13 });
      }
    } catch (err) {
      setDispatchFeedback(err instanceof Error ? err.message : 'AI route recommendation failed');
    } finally {
      setAiOptLoading(false);
    }
  };

  const handleApproveRecommendedDispatch = async () => {
    if (!recommendation || !selectedRequest) return;
    setDispatchBusy(true);
    setDispatchFeedback(null);
    try {
      const res = await api.approveDispatch(selectedRequest.id, {
        warehouseId: recommendation.recommendedWarehouse.id,
        vehicleId: recommendation.recommendedVehicle?.id,
      });
      onStateChange(res.state);
      setDispatchFeedback(
        `Dispatched ${recommendation.recommendedVehicle?.code ?? 'unit'} from ${
          recommendation.recommendedWarehouse.name
        }. Inventory reduced (${res.deductedSummary?.join(', ') || 'stock updated'}).`
      );
    } catch (err) {
      setDispatchFeedback(err instanceof Error ? err.message : 'Dispatch failed');
    } finally {
      setDispatchBusy(false);
    }
  };

  const handleZoomIn = () => mapInstanceRef.current?.zoomIn();
  const handleZoomOut = () => mapInstanceRef.current?.zoomOut();
  const handleFocusBengaluru = () => mapInstanceRef.current?.setView([12.95, 77.62], 12, { animate: true });
  const handleFitKarnataka = () => mapInstanceRef.current?.setView([12.75, 76.25], 7, { animate: true });

  const selectedRequest = state.requests.find((r) => r.id === selectedRequestId);

  return (
    <div className="space-y-5">
      {/* Control & Legend Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Live Tactical Map & Route Planning
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 mt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" /> Disasters & Critical Requests
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" /> Warehouses
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-600 inline-block" /> Hospitals
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Shelters
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> Vehicles
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(
            [
              ['disasters', 'Disasters'],
              ['warehouses', 'Warehouses'],
              ['facilities', 'Hospitals & Shelters'],
              ['vehicles', 'Vehicles'],
              ['requests', 'Requests'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Main Map + Route Planner Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          {/* Map Quick Navigation & Zoom Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleFocusBengaluru}
                className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5 text-blue-600" />
                <span>Bengaluru Sector</span>
              </button>
              <button
                type="button"
                onClick={handleFitKarnataka}
                className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-slate-600" />
                <span>All Karnataka</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                Zoom {zoomLevel} · {tileStatus === 'error' ? 'Tile Error' : 'OpenStreetMap'}
              </span>
              <div className="inline-flex items-center rounded-md border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  aria-label="Zoom out"
                  title="Zoom out"
                  className="px-2.5 py-1.5 hover:bg-slate-100 text-slate-700 border-r border-slate-200 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  aria-label="Zoom in"
                  title="Zoom in"
                  className="px-2.5 py-1.5 hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="relative w-full h-[400px] sm:h-[480px] lg:h-[540px]">
            <div
              ref={mapContainerRef}
              className="w-full h-full"
              style={{ width: '100%', height: '100%', minHeight: '380px' }}
            />
          </div>

          {/* Clicked Marker Details Strip */}
          {inspectedMarker && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
              <div>
                <div className="flex items-center gap-2 text-slate-500 mb-0.5">
                  <MapPin className="w-3.5 h-3.5 text-blue-600" />
                  <span className="font-semibold text-slate-700">{inspectedMarker.kind}</span>
                  <span>·</span>
                  <span>{inspectedMarker.subtitle}</span>
                </div>
                <div className="font-bold text-slate-900">{inspectedMarker.title}</div>
                <div className="text-slate-600 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  {inspectedMarker.details.map((d, i) => (
                    <span key={i}>{d}</span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedMarker(null)}
                className="text-slate-500 hover:text-slate-800 font-medium shrink-0 cursor-pointer"
              >
                Close
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Route className="w-5 h-5 text-blue-600" />
              <h3 className="text-base font-bold text-slate-900">AI Route Optimization</h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Target Emergency Request (Priority Ordered)
              </label>
              <select
                value={selectedRequestId}
                onChange={(e) => {
                  setSelectedRequestId(e.target.value);
                  setRecommendation(null);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {prioritizedRequests.map((r) => (
                  <option key={r.id} value={r.id}>
                    [{r.urgency}] {r.id} — {r.locationName} ({r.status})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={aiOptLoading || !selectedRequestId}
              onClick={handleAiRecommendRoute}
              className="w-full py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>
                {aiOptLoading
                  ? 'Finding Nearest Warehouse & Vehicle...'
                  : 'AI Recommend Nearest Warehouse & Vehicle'}
              </span>
            </button>

            {recommendation && (
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs space-y-2">
                <div className="font-bold text-blue-950">Recommended Dispatch Match</div>
                <div className="text-blue-900">{recommendation.reason}</div>
                {recommendation.shortageWarning && (
                  <div className="text-amber-800 font-medium">
                    {recommendation.shortageWarning}
                  </div>
                )}
                {currentUser.role === 'ADMIN' &&
                  selectedRequest &&
                  selectedRequest.status !== 'In Transit' &&
                  selectedRequest.status !== 'Delivered' && (
                    <button
                      type="button"
                      disabled={dispatchBusy}
                      onClick={handleApproveRecommendedDispatch}
                      className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {dispatchBusy ? 'Dispatching...' : 'Approve & Dispatch Recommended'}
                      </span>
                    </button>
                  )}
              </div>
            )}

            {dispatchFeedback && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {dispatchFeedback}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Dispatch Origin Warehouse
              </label>
              <select
                value={selectedOriginWarehouseId}
                onChange={(e) => setSelectedOriginWarehouseId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {state.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={routeLoading}
              onClick={() => handleCalculateRoute(selectedRequestId, selectedOriginWarehouseId)}
              className="w-full py-2 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{routeLoading ? 'Calculating Route...' : 'Calculate Dispatch Route'}</span>
            </button>

            {selectedRequest && (
              <div
                className={`pt-3 border-t border-slate-200 space-y-1.5 text-xs ${
                  selectedRequest.urgency === 'Critical' ? 'bg-red-50/70 p-2.5 rounded-lg border border-red-200' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Selected Request</span>
                  <StatusText
                    label={selectedRequest.urgency}
                    tone={getSeverityTone(selectedRequest.urgency)}
                  />
                </div>
                <div className="font-semibold text-slate-900">{selectedRequest.locationName}</div>
                <div className="text-slate-600">
                  {selectedRequest.peopleAffected} affected · Status: {selectedRequest.status}
                </div>
              </div>
            )}

            {routeInfo && (
              <div className="pt-3 border-t border-slate-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Route Source</span>
                  <StatusText
                    label={routeInfo.routeType}
                    tone={routeInfo.routeType === 'OSRM Live Route' ? 'info' : 'warning'}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <div className="text-slate-500">Distance</div>
                    <div className="text-base font-bold text-slate-900 tabular-nums">
                      {routeInfo.distanceKm} km
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Est. Delivery Time</div>
                    <div className="text-base font-bold text-slate-900 tabular-nums">
                      {routeInfo.etaMinutes} mins
                    </div>
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold mb-0.5">Unverified Road Hazard Notice</div>
                    <p className="leading-relaxed">{routeInfo.safetyNote}</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="text-xs text-slate-500 border-t border-slate-200 pt-3 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Vehicle pins move automatically along assigned routes when Demo Movement is active.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
