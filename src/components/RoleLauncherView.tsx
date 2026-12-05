import React from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Calculator,
  ChefHat,
  Crown,
  Lock,
  Package,
  Radio,
  ShieldCheck,
  UserCheck,
  Utensils,
} from 'lucide-react';
import { Branch, Role } from '../types/restaurant';
import { getAllowedNavsForRole, NAV_SHORT_LABELS } from '../utils/rbac';

interface RoleLauncherViewProps {
  roles: Role[];
  branches: Branch[];
  selectedBranchId: string;
  onSelectBranch: (branchId: string) => void;
  onSelectRole: (roleName: string) => void;
  wsConnected: boolean;
}

const ROLE_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  'Super Admin': ShieldCheck,
  'Restaurant Owner': Crown,
  'Branch Manager': UserCheck,
  Cashier: Calculator,
  Waiter: Utensils,
  'Head Chef': ChefHat,
  'Inventory Manager': Package,
  'HR & Accounts': Briefcase,
};

export const RoleLauncherView: React.FC<RoleLauncherViewProps> = ({
  roles,
  branches,
  selectedBranchId,
  onSelectBranch,
  onSelectRole,
  wsConnected,
}) => {
  const activeBranch = branches.find((b) => b.id === selectedBranchId) || branches[0];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-slate-900 text-white flex items-center justify-center font-bold text-sm">
              R
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-900">
                  Restaurant OS
                </span>
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600">
                  DEMO PORTAL
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                <Radio className={`w-3 h-3 ${wsConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
                <span>{wsConnected ? 'Live Sync Active' : 'Local Storage Mode'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Building2 className="w-4 h-4 text-slate-400" />
            <select
              value={activeBranch?.id || selectedBranchId}
              onChange={(e) => onSelectBranch(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white text-slate-800"
              aria-label="Select Demo Branch"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {/* Main Role Selection Grid */}
      <main className="flex-1 px-6 py-10">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="max-w-2xl space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Select a Demo Role to Enter
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Choose any operational role below to preview its dedicated workspace and permissions.
              Only <span className="font-semibold text-slate-900">Super Admin</span> has full
              access to every module, salary/payroll editor, and system administration tools.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {roles.map((role) => {
              const Icon = ROLE_ICON_MAP[role.name] || UserCheck;
              const allowedNavs = getAllowedNavsForRole(role.name);
              const isSuper = role.name === 'Super Admin';

              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => onSelectRole(role.name)}
                  className={`text-left rounded-lg border p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer group ${
                    isSuper
                      ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800 shadow-sm'
                      : 'bg-white text-slate-900 border-slate-200 hover:border-slate-400 hover:shadow-xs'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className={`w-9 h-9 rounded-md flex items-center justify-center ${
                          isSuper
                            ? 'bg-white/10 text-white'
                            : 'bg-slate-100 text-slate-700 group-hover:bg-slate-900 group-hover:text-white transition-colors'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase rounded border ${
                          isSuper
                            ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        {!isSuper && <Lock className="w-2.5 h-2.5" />}
                        {isSuper ? 'All Access' : `${allowedNavs.length} Modules`}
                      </span>
                    </div>

                    <div>
                      <h2
                        className={`text-base font-bold leading-snug ${
                          isSuper ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {role.name}
                      </h2>
                      <p
                        className={`text-xs mt-1 leading-relaxed ${
                          isSuper ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {role.description}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-dashed border-slate-200/20">
                      <div
                        className={`text-[10px] font-semibold uppercase tracking-wide mb-1.5 ${
                          isSuper ? 'text-slate-400' : 'text-slate-400'
                        }`}
                      >
                        Accessible Pages
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {isSuper ? (
                          <span className="text-[11px] font-medium text-emerald-300">
                            All 15 Modules + Payroll + System RBAC
                          </span>
                        ) : (
                          allowedNavs.map((navId) => (
                            <span
                              key={navId}
                              className="px-1.5 py-0.5 text-[11px] bg-slate-100 text-slate-700 rounded border border-slate-200/80"
                            >
                              {NAV_SHORT_LABELS[navId]}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`pt-3 border-t flex items-center justify-between text-xs font-semibold ${
                      isSuper
                        ? 'border-white/10 text-white'
                        : 'border-slate-100 text-slate-900'
                    }`}
                  >
                    <span>Enter as {role.name}</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
};
