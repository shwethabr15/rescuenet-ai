import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Bot,
  CloudRain,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  MessageSquare,
  Package,
  Shield,
  ShieldAlert,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './lib/api';
import type { NotificationItem, RescueNetState, UserAccount, UserRole } from './types';
import { AuthView } from './components/AuthView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { InteractiveMapModule } from './components/InteractiveMapModule';
import { EmergencyRequestsModule } from './components/EmergencyRequestsModule';
import { AgentCommandCenter } from './components/AgentCommandCenter';
import { InventoryModule } from './components/InventoryModule';
import { VehiclesModule } from './components/VehiclesModule';
import { DisasterWeatherModule } from './components/DisasterWeatherModule';
import { RescueNetAssistant } from './components/RescueNetAssistant';
import { AnalyticsReportsModule } from './components/AnalyticsReportsModule';
import { NotificationsModule } from './components/NotificationsModule';
import { TeamAccessModule } from './components/TeamAccessModule';

interface NavItem {
  id: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard Overview',
    icon: LayoutDashboard,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'map',
    label: 'Live Map & Routes',
    icon: MapIcon,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'requests',
    label: 'Emergency Requests',
    icon: ShieldAlert,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'agents',
    label: 'AI Agent Command',
    icon: Bot,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION'],
  },
  {
    id: 'inventory',
    label: 'Supply Inventory',
    icon: Package,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION'],
  },
  {
    id: 'vehicles',
    label: 'Vehicles & Deliveries',
    icon: Truck,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'disasters',
    label: 'Disaster & Weather',
    icon: CloudRain,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'assistant',
    label: 'RescueNet Assistant',
    icon: MessageSquare,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'reports',
    label: 'Analytics & Reports',
    icon: BarChart3,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION'],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    icon: Bell,
    roles: ['ADMIN', 'RELIEF_ORGANIZATION', 'VOLUNTEER'],
  },
  {
    id: 'team',
    label: 'Team & Access',
    icon: Users,
    roles: ['ADMIN'],
  },
];

export default function App() {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [state, setState] = useState<RescueNetState | null>(null);
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mapRequestId, setMapRequestId] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    const fresh = await api.getState();
    setState(fresh);
  }, []);

  // Restore session on mount
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .me()
      .then(async (res) => {
        setUser(res.user);
        await loadState();
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => {
        setAuthChecking(false);
      });
  }, [loadState]);

  // Poll for real-time simulated vehicle movement along routes while authenticated
  useEffect(() => {
    if (!user || !state?.simulatedVehicleMovement) return;
    const timer = setInterval(() => {
      loadState().catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [user, state?.simulatedVehicleMovement, loadState]);

  const handleAuthenticated = async (loggedInUser: UserAccount) => {
    setUser(loggedInUser);
    setActiveTab('dashboard');
    await loadState();
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setStoredToken(null);
    setUser(null);
    setState(null);
  };

  const handleJumpToMapRequest = (reqId: string) => {
    setMapRequestId(reqId);
    setActiveTab('map');
  };

  const handleJumpFromNotification = (n: NotificationItem) => {
    if (n.type === 'low_inventory') setActiveTab('inventory');
    else if (n.type === 'weather_alert') setActiveTab('disasters');
    else if (n.type === 'vehicle_delay') setActiveTab('vehicles');
    else setActiveTab('requests');
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#0A1324] flex items-center justify-center text-white text-sm">
        Initializing RescueNet AI Command Center...
      </div>
    );
  }

  if (!user || !state) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const unreadAlerts = state.notifications.filter((n) => !n.read).length;
  const activeNavObj = allowedNav.find((n) => n.id === activeTab) ?? allowedNav[0];

  return (
    <div className="min-h-screen bg-[#0A1324] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#0F1B33] border-r border-slate-800 text-slate-200 flex flex-col justify-between transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="px-5 py-5 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center shrink-0">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className="text-sm font-bold text-white tracking-tight whitespace-nowrap">
                  RESCUENET AI
                </div>
                <div className="text-[11px] text-slate-400">Command Platform</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {allowedNav.map((item) => {
              const Icon = item.icon;
              const active = activeNavObj.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 whitespace-nowrap">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadAlerts > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-red-600 text-white rounded">
                      {unreadAlerts}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{user.name}</div>
            <div className="text-slate-400 truncate">{user.organization}</div>
            <div className="text-[11px] text-blue-400 font-mono mt-0.5">
              {user.role.replace('_', ' ')}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar (3 zones) */}
        <header className="bg-[#0F1B33] border-b border-slate-800 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {activeNavObj.label}
              </div>
              <div className="text-xs text-slate-400 truncate hidden sm:block">
                Intelligent Coordination. Faster Relief. Saving Lives. · Simulated Demo Scenario
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className="relative p-2 text-slate-300 hover:text-white bg-slate-800/80 rounded-lg cursor-pointer"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadAlerts > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                  {unreadAlerts}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('assistant')}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Ask RescueNet AI</span>
            </button>
          </div>
        </header>

        {/* Active Module Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeNavObj.id === 'dashboard' && (
            <OverviewDashboard
              state={state}
              currentUser={user}
              onStateChange={setState}
              onNavigate={setActiveTab}
              onSelectRequestOnMap={handleJumpToMapRequest}
            />
          )}

          {activeNavObj.id === 'map' && (
            <InteractiveMapModule
              state={state}
              currentUser={user}
              onStateChange={setState}
              initialSelectedRequestId={mapRequestId}
            />
          )}

          {activeNavObj.id === 'requests' && (
            <EmergencyRequestsModule
              state={state}
              currentUser={user}
              onStateChange={setState}
              onViewRouteOnMap={handleJumpToMapRequest}
            />
          )}

          {activeNavObj.id === 'agents' && (
            <AgentCommandCenter
              state={state}
              currentUser={user}
              onStateChange={setState}
              onNavigateRequests={() => setActiveTab('requests')}
            />
          )}

          {activeNavObj.id === 'inventory' && (
            <InventoryModule
              state={state}
              currentUser={user}
              onRefreshState={loadState}
            />
          )}

          {activeNavObj.id === 'vehicles' && (
            <VehiclesModule
              state={state}
              currentUser={user}
              onStateChange={setState}
              onOpenMap={() => setActiveTab('map')}
            />
          )}

          {activeNavObj.id === 'disasters' && (
            <DisasterWeatherModule
              state={state}
              currentUser={user}
              onRefreshState={loadState}
              onStateChange={setState}
            />
          )}

          {activeNavObj.id === 'assistant' && <RescueNetAssistant />}

          {activeNavObj.id === 'reports' && <AnalyticsReportsModule state={state} />}

          {activeNavObj.id === 'notifications' && (
            <NotificationsModule
              state={state}
              onStateChange={setState}
              onJumpToRelated={handleJumpFromNotification}
            />
          )}

          {activeNavObj.id === 'team' && (
            <TeamAccessModule
              state={state}
              currentUser={user}
              onRefreshState={loadState}
              onStateChange={setState}
            />
          )}
        </main>
      </div>
    </div>
  );
}
