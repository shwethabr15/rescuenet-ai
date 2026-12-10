import { useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  CloudRain,
  Navigation,
  Package,
  RefreshCw,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import type { AgentId, RescueNetState, UserAccount } from '../types';
import { api } from '../lib/api';
import { formatTimestamp, getSeverityTone, StatusText } from './StatusText';

interface AgentCommandCenterProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onStateChange: (state: RescueNetState) => void;
  onNavigateRequests: () => void;
}

const AGENT_ICONS: Record<AgentId, typeof Bot> = {
  weather: CloudRain,
  supply: Package,
  route: Navigation,
  emergency: ShieldAlert,
  delivery: Truck,
};

export function AgentCommandCenter({
  state,
  currentUser,
  onStateChange,
  onNavigateRequests,
}: AgentCommandCenterProps) {
  const [selectedReqId, setSelectedReqId] = useState<string>(
    state.requests.find((r) => r.status !== 'Delivered')?.id || state.requests[0]?.id || ''
  );
  const [sweepBusy, setSweepBusy] = useState(false);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [runningAgentId, setRunningAgentId] = useState<AgentId | null>(null);
  const [sweepReport, setSweepReport] = useState<
    { agentId: string; name: string; executed: boolean; executionSource: string; detail: string }[] | null
  >(null);
  const [message, setMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const handleRunLogisticsSweep = async () => {
    setSweepBusy(true);
    setMessage(null);
    setSweepReport(null);
    try {
      const res = await api.optimizeFleet();
      onStateChange({
        ...state,
        agents: res.agents,
        activities: res.activities,
      });
      setSweepReport(res.executionReport);
      const passed = res.executionReport.filter((r) => r.executed).length;
      const failed = res.executionReport.length - passed;
      setMessage({
        type: failed > 0 ? 'error' : 'info',
        text:
          failed > 0
            ? `Gemini Logistics Sweep executed ${passed}/${res.executionReport.length} agents (${failed} omitted/failed). Review per-agent report below.`
            : `Gemini Logistics Sweep executed all 5 agents (${res.poweredBy}) using live disaster, request, inventory, and fleet data.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'AI sweep failed',
      });
    } finally {
      setSweepBusy(false);
    }
  };

  const handleRunSingleAgent = async (agentId: AgentId) => {
    setRunningAgentId(agentId);
    setMessage(null);
    try {
      const res = await api.runSingleAgent(agentId, selectedReqId || undefined);
      onStateChange({
        ...state,
        agents: res.agents,
      });
      setMessage({
        type: 'info',
        text: `${res.agent.name} executed via ${res.executionSource}: ${res.result}`,
      });
    } catch (err) {
      const freshState = await api.getState().catch(() => null);
      if (freshState) onStateChange(freshState);
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : `Agent ${agentId} execution failed`,
      });
    } finally {
      setRunningAgentId(null);
    }
  };

  const handleRunWorkflowOnRequest = async () => {
    if (!selectedReqId) return;
    setWorkflowBusy(true);
    setMessage(null);
    try {
      const res = await api.runRequestAgents(selectedReqId);
      onStateChange(res.state);
      if (res.geminiError) {
        setMessage({
          type: 'error',
          text: `Deterministic logistics plan built for ${selectedReqId} (Gemini AI failed: ${res.geminiError}).`,
        });
      } else {
        setMessage({
          type: 'info',
          text: `Coordinated 5-Agent Gemini AI workflow completed for ${selectedReqId}. Review proposal below before Admin approval.`,
        });
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Workflow failed',
      });
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleApproveProposal = async (reqId: string) => {
    setWorkflowBusy(true);
    setMessage(null);
    try {
      const res = await api.approveDispatch(reqId, {});
      onStateChange(res.state);
      setMessage({
        type: 'info',
        text: `Administrator approved and dispatched proposal for ${reqId}.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Approval failed',
      });
    } finally {
      setWorkflowBusy(false);
    }
  };

  const pendingProposals = state.requests.filter(
    (r) => r.workflowProposal && r.workflowProposal.approvalStatus === 'Pending Admin Approval'
  );
  const inspectedRequest = state.requests.find((r) => r.id === selectedReqId);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            AI Multi-Agent Command Center
          </h2>
          <p className="text-xs text-slate-500">
            Five specialized AI agents collaborating on shared disaster, inventory, route, and fleet state
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={sweepBusy}
            onClick={handleRunLogisticsSweep}
            className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${sweepBusy ? 'animate-spin' : ''}`} />
            <span>{sweepBusy ? 'Running 5-Agent Sweep...' : 'Run Gemini Logistics Sweep'}</span>
          </button>
          <button
            type="button"
            onClick={onNavigateRequests}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
          >
            Open Requests Queue
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
            message.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{message.text}</span>
        </div>
      )}

      {sweepReport && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="text-xs font-bold text-slate-900">
            Latest 5-Agent Sweep Execution Report
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            {sweepReport.map((item) => (
              <div
                key={item.agentId}
                className={`p-2.5 rounded-lg border ${
                  item.executed
                    ? 'bg-emerald-50/60 border-emerald-200'
                    : 'bg-red-50/70 border-red-200'
                }`}
              >
                <div className="font-semibold text-slate-900">{item.name}</div>
                <div className="text-[11px] font-medium mt-0.5">
                  {item.executed ? `Executed (${item.executionSource})` : 'Failed / Not Executed'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5 Agent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {state.agents.map((agent) => {
          const Icon = AGENT_ICONS[agent.id] || Bot;
          const isAgentBusy = runningAgentId === agent.id;
          return (
            <div
              key={agent.id}
              className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{agent.name}</h3>
                      <p className="text-[11px] text-slate-500">{agent.specialty}</p>
                    </div>
                  </div>
                  <StatusText label={agent.status} tone={getSeverityTone(agent.status)} />
                </div>

                <div className="text-xs space-y-2 border-t border-slate-100 pt-3">
                  <div>
                    <span className="font-semibold text-slate-700">Current Task: </span>
                    <span className="text-slate-600">{agent.currentTask}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">Latest Decision: </span>
                    <span className="text-slate-600">{agent.latestDecision}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
                    <span className="font-semibold text-slate-900">AI Recommendation: </span>
                    {agent.recommendation}
                  </div>
                  {agent.executionSource && (
                    <div className="text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">Source: </span>
                      <span
                        className={
                          agent.executionSource === 'Live Gemini AI'
                            ? 'text-emerald-700 font-semibold'
                            : agent.executionSource === 'Failed'
                            ? 'text-red-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {agent.executionSource}
                      </span>
                      {agent.executionDetail ? ` — ${agent.executionDetail}` : ''}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  Updated {formatTimestamp(agent.timestamp)}
                </span>
                <button
                  type="button"
                  disabled={isAgentBusy || sweepBusy || workflowBusy}
                  onClick={() => handleRunSingleAgent(agent.id)}
                  className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-md cursor-pointer disabled:opacity-50"
                >
                  {isAgentBusy ? 'Running...' : 'Run Agent'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Coordinated 5-Step Request Workflow Runner & Admin Approval Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                5-Agent Coordinated Response Workflow
              </h3>
              <p className="text-xs text-slate-500">
                Weather Intelligence → Emergency Triage → Supply Check → Route Plan → Delivery Assignment
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              value={selectedReqId}
              onChange={(e) => setSelectedReqId(e.target.value)}
              className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {state.requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} — {r.locationName} ({r.urgency} · {r.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={workflowBusy || !selectedReqId}
              onClick={handleRunWorkflowOnRequest}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {workflowBusy ? 'Coordinating 5 Agents...' : 'Run 5-Agent Workflow'}
            </button>
          </div>

          {inspectedRequest?.workflowProposal ? (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  Proposal for <strong className="text-slate-900">{inspectedRequest.id}</strong> (
                  {inspectedRequest.workflowProposal.poweredBy})
                </span>
                <StatusText
                  label={inspectedRequest.workflowProposal.approvalStatus}
                  tone={getSeverityTone(inspectedRequest.workflowProposal.approvalStatus)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {inspectedRequest.workflowProposal.weatherAssessment && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 sm:col-span-2">
                    <div className="font-bold text-slate-900 mb-1">
                      Step 1 · Weather Intelligence Agent
                    </div>
                    <p className="text-slate-600">
                      {inspectedRequest.workflowProposal.weatherAssessment.agentSummary}
                    </p>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {inspectedRequest.workflowProposal.weatherAssessment.weatherCondition}
                    </div>
                  </div>
                )}
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900 mb-1">
                    Step 2 · Emergency Request Agent
                  </div>
                  <p className="text-slate-600">
                    {inspectedRequest.workflowProposal.urgencyAssessment.agentSummary}
                  </p>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Org: {inspectedRequest.workflowProposal.urgencyAssessment.recommendedOrg}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900 mb-1">
                    Step 3 · Supply Management Agent
                  </div>
                  <p className="text-slate-600">
                    {inspectedRequest.workflowProposal.supplyCheck.agentSummary}
                  </p>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Hub: {inspectedRequest.workflowProposal.supplyCheck.warehouseName}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900 mb-1">
                    Step 4 · Route Optimization Agent
                  </div>
                  <p className="text-slate-600">
                    {inspectedRequest.workflowProposal.routePlan.agentSummary}
                  </p>
                  <div className="text-[11px] text-amber-700 mt-1">
                    {inspectedRequest.workflowProposal.routePlan.routeType} ·{' '}
                    {inspectedRequest.workflowProposal.routePlan.distanceKm} km
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-bold text-slate-900 mb-1">
                    Step 5 · Delivery Coordination Agent
                  </div>
                  <p className="text-slate-600">
                    {inspectedRequest.workflowProposal.deliveryProposal.agentSummary}
                  </p>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Proposed Unit: {inspectedRequest.workflowProposal.deliveryProposal.vehicleCode}
                  </div>
                </div>
              </div>

              {currentUser.role === 'ADMIN' &&
                inspectedRequest.workflowProposal.approvalStatus === 'Pending Admin Approval' && (
                  <button
                    type="button"
                    disabled={workflowBusy}
                    onClick={() => handleApproveProposal(inspectedRequest.id)}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Approve Proposal & Dispatch Resources</span>
                  </button>
                )}
            </div>
          ) : (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Select a request and click <strong>Run 5-Agent Workflow</strong> to generate a coordinated dispatch proposal.
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-base font-bold text-slate-900">
            Proposals Pending Admin Approval ({pendingProposals.length})
          </h3>
          <p className="text-xs text-slate-500">
            AI agents never dispatch real-world supplies or vehicles without Administrator sign-off.
          </p>
          {pendingProposals.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No pending AI proposals awaiting approval. Submit a new request or run the workflow simulator.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingProposals.map((r) => (
                <div key={r.id} className="py-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{r.id}</span>
                    <StatusText label={r.urgency} tone={getSeverityTone(r.urgency)} />
                  </div>
                  <div className="font-semibold text-slate-800">{r.locationName}</div>
                  <div className="text-slate-600">
                    Hub: {r.workflowProposal?.supplyCheck.warehouseName} · Unit:{' '}
                    {r.workflowProposal?.deliveryProposal.vehicleCode}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedReqId(r.id)}
                      className="text-blue-700 font-semibold hover:underline cursor-pointer"
                    >
                      Inspect
                    </button>
                    {currentUser.role === 'ADMIN' && (
                      <button
                        type="button"
                        disabled={workflowBusy}
                        onClick={() => handleApproveProposal(r.id)}
                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded cursor-pointer"
                      >
                        Approve & Dispatch
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
