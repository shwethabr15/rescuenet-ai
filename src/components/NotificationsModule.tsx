import { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import type { NotificationItem, RescueNetState } from '../types';
import { api } from '../lib/api';
import { formatTimestamp, StatusText } from './StatusText';

interface NotificationsModuleProps {
  state: RescueNetState;
  onStateChange: (state: RescueNetState) => void;
  onJumpToRelated: (n: NotificationItem) => void;
}

const TYPE_LABELS: Record<NotificationItem['type'], string> = {
  critical_request: 'Critical Request',
  low_inventory: 'Low Inventory',
  weather_alert: 'Weather Alert',
  vehicle_delay: 'Vehicle Delay',
  delivery_success: 'Delivery Completed',
  pending_approval: 'Pending Approval',
};

export function NotificationsModule({
  state,
  onStateChange,
  onJumpToRelated,
}: NotificationsModuleProps) {
  const [filter, setFilter] = useState<'ALL' | 'UNREAD' | NotificationItem['type']>('ALL');

  const handleMarkRead = async (id?: string) => {
    const res = await api.markNotificationRead(id);
    onStateChange({ ...state, notifications: res.notifications });
  };

  const filtered = state.notifications.filter((n) => {
    if (filter === 'ALL') return true;
    if (filter === 'UNREAD') return !n.read;
    return n.type === filter;
  });

  const unreadCount = state.notifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Notifications & Alert Center</h2>
          <p className="text-xs text-slate-500">
            {unreadCount} unread alerts across critical requests, low stock, weather, and fleet delays
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleMarkRead()}
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <CheckCheck className="w-4 h-4" />
          <span>Mark All as Read</span>
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['ALL', 'All Alerts'],
            ['UNREAD', `Unread (${unreadCount})`],
            ['critical_request', 'Critical Requests'],
            ['low_inventory', 'Low Inventory'],
            ['weather_alert', 'Weather Alerts'],
            ['vehicle_delay', 'Vehicle Delays'],
            ['pending_approval', 'Pending Approvals'],
            ['delivery_success', 'Deliveries'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilter(val)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              filter === val
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            <Bell className="w-6 h-6 mx-auto mb-2 text-slate-300" />
            No notifications match this filter.
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.read ? 'bg-white' : 'bg-blue-50/40'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <StatusText
                    label={TYPE_LABELS[n.type]}
                    tone={
                      n.type === 'critical_request' || n.type === 'vehicle_delay'
                        ? 'critical'
                        : n.type === 'delivery_success'
                        ? 'success'
                        : 'warning'
                    }
                  />
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500 font-mono text-[11px] tabular-nums">
                    {formatTimestamp(n.timestamp)}
                  </span>
                  {!n.read && (
                    <>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-blue-700">Unread</span>
                    </>
                  )}
                </div>
                <div className="text-sm font-bold text-slate-900">{n.title}</div>
                <p className="text-xs text-slate-600">{n.message}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onJumpToRelated(n)}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Inspect
                </button>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n.id)}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
