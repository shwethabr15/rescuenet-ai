import React, { useState } from 'react';
import { Shield, Truck, Building2, ArrowRight, AlertCircle, Lock, Mail, User } from 'lucide-react';
import { api, setStoredToken } from '../lib/api';
import type { UserAccount, UserRole } from '../types';

interface AuthViewProps {
  onAuthenticated: (user: UserAccount) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('admin@rescuenet.gov.in');
  const [password, setPassword] = useState('demo-password');
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserRole>('RELIEF_ORGANIZATION');
  const [organization, setOrganization] = useState('');
  const [assignedRegion, setAssignedRegion] = useState('Bengaluru Sector');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else {
        if (!name.trim() || !email.trim() || password.length < 4) {
          throw new Error('Please fill name, valid email, and password (min 4 characters).');
        }
        const res = await api.register({
          name,
          email,
          password,
          role,
          organization,
          assignedRegion,
        });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (demoRole: UserRole) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login({ demoRole });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A1324] flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Briefing Panel */}
        <div className="lg:col-span-6 flex flex-col justify-between text-white py-4">
          <div>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-lg bg-red-600 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">RESCUENET AI</h1>
                <p className="text-sm text-slate-300">
                  Intelligent Coordination. Faster Relief. Saving Lives.
                </p>
              </div>
            </div>

            <h2 className="text-3xl sm:text-4xl font-bold leading-tight text-white mb-4 [text-wrap:balance]">
              Disaster Emergency Response & Supply Chain Command
            </h2>
            <p className="text-slate-300 text-base leading-relaxed mb-8">
              Coordinate multi-agency emergency requests, warehouse allocations, relief fleets,
              and Gemini-powered decision support across floods, cyclones, and landslides.
            </p>

            <div className="space-y-4 border-t border-slate-800 pt-6">
              <p className="text-xs font-semibold text-slate-400 tracking-wide">
                Quick Demo Role Access (Simulated Karnataka Disaster Dataset)
              </p>
              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin('ADMIN')}
                  className="flex items-center justify-between px-4 py-3 rounded-lg bg-[#12203B] hover:bg-[#192C4F] border border-slate-700 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Shield className="w-5 h-5 text-red-400 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Command Administrator
                      </div>
                      <div className="text-xs text-slate-400">
                        Full system access · Approve dispatches · Manage users & fleets
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin('RELIEF_ORGANIZATION')}
                  className="flex items-center justify-between px-4 py-3 rounded-lg bg-[#12203B] hover:bg-[#192C4F] border border-slate-700 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Building2 className="w-5 h-5 text-blue-400 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Relief Organization (NGO)
                      </div>
                      <div className="text-xs text-slate-400">
                        Manage warehouse inventory · Accept assignments · Update progress
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin('VOLUNTEER')}
                  className="flex items-center justify-between px-4 py-3 rounded-lg bg-[#12203B] hover:bg-[#192C4F] border border-slate-700 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Truck className="w-5 h-5 text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Delivery Volunteer
                      </div>
                      <div className="text-xs text-slate-400">
                        View assigned dispatches · Route instructions · Update delivery status
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-400 mt-8">
            Demo Mode Active: Preloaded Bengaluru, Coastal Karnataka & Kodagu scenarios are clearly marked as simulated demo data.
          </p>
        </div>

        {/* Right Login / Registration Card */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 sm:p-8 flex flex-col justify-center">
          <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg mb-6 w-fit">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register Responder
            </button>
          </div>

          <h3 className="text-xl font-bold text-slate-900 mb-1">
            {mode === 'login' ? 'Sign in to Command Center' : 'Create Responder Account'}
          </h3>
          <p className="text-sm text-slate-500 mb-6">
            {mode === 'login'
              ? 'Use demo credentials (password: demo-password) or a registered account.'
              : 'Register an administrator, relief organization, or field volunteer profile.'}
          </p>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organization.org"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Operational Role
                    </label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="RELIEF_ORGANIZATION">Relief Organization</option>
                      <option value="VOLUNTEER">Delivery Volunteer</option>
                      <option value="ADMIN">Administrator</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Assigned Region
                    </label>
                    <input
                      type="text"
                      value={assignedRegion}
                      onChange={(e) => setAssignedRegion(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Organization / Unit Name
                  </label>
                  <input
                    type="text"
                    required
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="e.g. Coastal Medical Relief Trust"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading
                ? 'Authenticating...'
                : mode === 'login'
                ? 'Sign In to RescueNet AI'
                : 'Register & Enter Command Center'}
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-5 pt-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
              <div className="font-semibold text-slate-700">Demo Accounts (password: demo-password):</div>
              <div>Admin: admin@rescuenet.gov.in</div>
              <div>Relief Org: ngo@rescuenet.org · Volunteer: volunteer@rescuenet.org</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
