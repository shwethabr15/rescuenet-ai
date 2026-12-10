import { useState } from 'react';
import { RefreshCw, Shield, Users } from 'lucide-react';
import type { RescueNetState, UserAccount, UserRole } from '../types';
import { api } from '../lib/api';
import { StatusText } from './StatusText';

interface TeamAccessModuleProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onRefreshState: () => Promise<void>;
  onStateChange: (state: RescueNetState) => void;
}

export function TeamAccessModule({
  state,
  currentUser,
  onRefreshState,
  onStateChange,
}: TeamAccessModuleProps) {
  const isAdmin = currentUser.role === 'ADMIN';
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleUpdateUser = async (
    id: string,
    payload: Partial<Pick<UserAccount, 'role' | 'active'>>
  ) => {
    setBusy(true);
    setMessage(null);
    try {
      await api.updateUser(id, payload);
      await onRefreshState();
      setMessage('Updated user permissions.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const fresh = await api.resetDemo();
      onStateChange(fresh);
      setMessage('Restored initial Karnataka demo dataset.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Team, Roles & Demo Controls</h2>
          <p className="text-xs text-slate-500">
            Role-based access control across Administrators, Relief Organizations, and Volunteers
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            disabled={busy}
            onClick={handleResetDemo}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reset Demo Scenario Data</span>
          </button>
        )}
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          {message}
        </div>
      )}

      {/* Role Permissions Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="w-4 h-4 text-red-600" />
            <span>Administrator (ADMIN)</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Full system access: manage users, approve emergency requests, authorize resource dispatches, manage supplies & fleet, publish disasters, and export analytics.
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Relief Organization</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            View assigned emergency requests, add/edit/delete warehouse inventory, accept approved delivery assignments, and update delivery progress.
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>Delivery Volunteer</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            View assigned deliveries, inspect route instructions on the interactive map, and update live delivery status (On the way, Delivered, Delayed).
          </p>
        </div>
      </div>

      {/* User Directory */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">
            Registered Responders ({state.users.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">Name & Email</th>
                <th className="py-3 px-4">Organization</th>
                <th className="py-3 px-4">Region</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                {isAdmin && <th className="py-3 px-4 text-right">Admin Controls</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">
                      {u.name} {u.id === currentUser.id ? '(You)' : ''}
                    </div>
                    <div className="text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{u.organization}</td>
                  <td className="py-3 px-4 text-slate-600">{u.assignedRegion}</td>
                  <td className="py-3 px-4 font-mono text-slate-800">{u.role}</td>
                  <td className="py-3 px-4">
                    <StatusText
                      label={u.active ? 'Active' : 'Inactive'}
                      tone={u.active ? 'success' : 'neutral'}
                    />
                  </td>
                  {isAdmin && (
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <select
                          aria-label={`Change role for ${u.name}`}
                          value={u.role}
                          disabled={busy || u.id === currentUser.id}
                          onChange={(e) =>
                            handleUpdateUser(u.id, { role: e.target.value as UserRole })
                          }
                          className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="RELIEF_ORGANIZATION">RELIEF_ORGANIZATION</option>
                          <option value="VOLUNTEER">VOLUNTEER</option>
                        </select>
                        <button
                          type="button"
                          disabled={busy || u.id === currentUser.id}
                          onClick={() => handleUpdateUser(u.id, { active: !u.active })}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold rounded disabled:opacity-50 cursor-pointer"
                        >
                          {u.active ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
