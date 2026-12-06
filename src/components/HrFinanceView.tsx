import React, { useEffect, useMemo, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  Banknote,
  Check,
  Fingerprint,
  Lock,
  Printer,
  Radio,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { Branch, LiveSocketEvent, RestaurantState, StaffUser } from '../types/restaurant';
import { formatMoney, formatTimeAgo } from '../utils/format';

interface HrFinanceViewProps {
  mode: 'hr' | 'finance';
  actorRole: string;
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  wsConnected?: boolean;
  liveEvents?: LiveSocketEvent[];
  focusedTab?: 'staff' | 'biometric' | 'leaves' | null;
  focusedStaffId?: string | null;
  focusedLeaveId?: string | null;
  onClearFocus?: () => void;
}

function calcNetSalary(member: StaffUser): number {
  const basic = member.basic_salary ?? 0;
  const house = member.house_allowance ?? 0;
  const med = member.medical_allowance ?? 0;
  const ot = member.overtime_pay ?? 0;
  const bonus = member.bonus ?? 0;
  const ded = member.deduction ?? 0;
  const adv = member.advance_taken ?? 0;
  return Math.max(0, basic + house + med + ot + bonus - ded - adv);
}

export const HrFinanceView: React.FC<HrFinanceViewProps> = ({
  mode,
  actorRole,
  state,
  branch,
  onMutate,
  wsConnected = true,
  liveEvents = [],
  focusedTab = null,
  focusedStaffId = null,
  focusedLeaveId = null,
  onClearFocus,
}) => {
  const isSuperAdmin = actorRole === 'Super Admin';

  // HR tabs & modals
  const [hrTab, setHrTab] = useState<'staff' | 'biometric' | 'leaves'>(focusedTab || 'staff');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffUser | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [hrError, setHrError] = useState<string | null>(null);
  const [hrNotice, setHrNotice] = useState<string | null>(null);
  const [printingPayslip, setPrintingPayslip] = useState<{
    name: string;
    employee_code: string;
    biometric_id: string;
    designation: string;
    department: string;
    role_name: string;
    joining_date: string;
    phone: string;
    bank_account: string | null;
    basic_salary: number;
    house_allowance: number;
    medical_allowance: number;
    overtime_pay: number;
    bonus: number;
    deduction: number;
    advance_taken: number;
    net_payable: number;
  } | null>(null);

  // Add Staff Form
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRoleId, setNewRoleId] = useState(state.roles[4]?.id || 'role-waiter');
  const [newDesignation, setNewDesignation] = useState('');
  const [newDepartment, setNewDepartment] = useState('Service');
  const [newShift, setNewShift] = useState('Morning (10:00 - 18:00)');
  const [newBioId, setNewBioId] = useState('');
  const [newBasic, setNewBasic] = useState('22000');
  const [newHouse, setNewHouse] = useState('5500');
  const [newMed, setNewMed] = useState('1500');
  const [newNid, setNewNid] = useState('');
  const [newEmergency, setNewEmergency] = useState('');
  const [newBank, setNewBank] = useState('');

  // Edit Staff / Salary Form inside modal
  const [editForm, setEditForm] = useState<{
    role_id: string;
    designation: string;
    department: string;
    shift_name: string;
    biometric_id: string;
    basic_salary: string;
    house_allowance: string;
    medical_allowance: string;
    overtime_pay: string;
    bonus: string;
    deduction: string;
    advance_taken: string;
    nid_number: string;
    emergency_contact: string;
    bank_account: string;
  } | null>(null);

  // Biometric Punch Tester
  const [bioTargetId, setBioTargetId] = useState(state.staff[0]?.biometric_id || 'BIO-1001');
  const [bioDeviceId, setBioDeviceId] = useState(state.biometric_devices[0]?.id || 'dev-zk-1');
  const [bioPunchType, setBioPunchType] = useState<'auto' | 'check_in' | 'check_out'>('auto');
  const [showWebhookDocs, setShowWebhookDocs] = useState(false);

  // Finance states
  const [openingCash, setOpeningCash] = useState('5000');
  const [actualCash, setActualCash] = useState('');
  const [expCategory, setExpCategory] = useState('Kitchen Supplies');
  const [expAmount, setExpAmount] = useState('');
  const [expSource, setExpSource] = useState<'cash_drawer' | 'bank' | 'bkash'>('cash_drawer');
  const [expNote, setExpNote] = useState('');

  const activeStaff = useMemo(
    () => state.staff.filter((s) => !s.deleted_at),
    [state.staff]
  );

  const openDetails = (member: StaffUser) => {
    setSelectedStaff(member);
    setConfirmDeleteId(null);
    setHrError(null);
    setEditForm({
      role_id: member.role_id,
      designation: member.designation,
      department: member.department,
      shift_name: member.shift_name,
      biometric_id: member.biometric_id,
      basic_salary: String(member.basic_salary ?? 0),
      house_allowance: String(member.house_allowance ?? 0),
      medical_allowance: String(member.medical_allowance ?? 0),
      overtime_pay: String(member.overtime_pay ?? 0),
      bonus: String(member.bonus ?? 0),
      deduction: String(member.deduction ?? 0),
      advance_taken: String(member.advance_taken ?? 0),
      nid_number: member.nid_number || '',
      emergency_contact: member.emergency_contact || '',
      bank_account: member.bank_account || '',
    });
  };

  const handlePrintPayslip = (member: StaffUser, overrides?: typeof editForm) => {
    const basic = Number(overrides ? overrides.basic_salary : member.basic_salary) || 0;
    const house = Number(overrides ? overrides.house_allowance : member.house_allowance) || 0;
    const med = Number(overrides ? overrides.medical_allowance : member.medical_allowance) || 0;
    const ot = Number(overrides ? overrides.overtime_pay : member.overtime_pay) || 0;
    const bonus = Number(overrides ? overrides.bonus : member.bonus) || 0;
    const ded = Number(overrides ? overrides.deduction : member.deduction) || 0;
    const adv = Number(overrides ? overrides.advance_taken : member.advance_taken) || 0;
    const net = Math.max(0, basic + house + med + ot + bonus - ded - adv);
    const roleName = overrides
      ? state.roles.find((r) => r.id === overrides.role_id)?.name || member.role_name
      : member.role_name;

    flushSync(() => {
      setPrintingPayslip({
        name: member.name,
        employee_code: member.employee_code,
        biometric_id: overrides ? overrides.biometric_id : member.biometric_id,
        designation: overrides ? overrides.designation : member.designation,
        department: overrides ? overrides.department : member.department,
        role_name: roleName,
        joining_date: member.joining_date,
        phone: member.phone,
        bank_account: overrides ? overrides.bank_account || null : member.bank_account || null,
        basic_salary: basic,
        house_allowance: house,
        medical_allowance: med,
        overtime_pay: ot,
        bonus,
        deduction: ded,
        advance_taken: adv,
        net_payable: net,
      });
    });

    const prevTitle = document.title;
    document.title = `Payslip - ${member.name} (${member.employee_code})`;
    document.body.classList.add('printing-payslip');

    const cleanup = () => {
      document.body.classList.remove('printing-payslip');
      document.title = prevTitle;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    window.print();
    window.setTimeout(cleanup, 1500);
  };

  useEffect(() => {
    if (focusedTab) {
      setHrTab(focusedTab);
    }
  }, [focusedTab]);

  useEffect(() => {
    if (!focusedStaffId || !isSuperAdmin) return;
    const match = activeStaff.find((s) => s.id === focusedStaffId);
    if (match) {
      openDetails(match);
      onClearFocus?.();
    }
  }, [focusedStaffId, isSuperAdmin, activeStaff, onClearFocus]);

  const staffLiveEvents = liveEvents.filter((e) => e.domain === 'staff').slice(0, 3);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setHrError(null);
    try {
      await onMutate('/api/staff', 'POST', {
        branch_id: branch.id,
        name: newName,
        phone: newPhone,
        email: newEmail,
        role_id: newRoleId,
        designation: newDesignation,
        department: newDepartment,
        shift_name: newShift,
        biometric_id: newBioId,
        basic_salary: Number(newBasic) || 0,
        house_allowance: Number(newHouse) || 0,
        medical_allowance: Number(newMed) || 0,
        nid_number: newNid,
        emergency_contact: newEmergency,
        bank_account: newBank,
      });
      setShowAddModal(false);
      setNewName('');
      setNewPhone('');
      setNewEmail('');
      setNewDesignation('');
      setNewBioId('');
      setNewNid('');
      setNewEmergency('');
      setNewBank('');
      setHrNotice('New staff member added with biometric enrollment.');
      setTimeout(() => setHrNotice(null), 3000);
    } catch (err) {
      setHrError(err instanceof Error ? err.message : 'Failed to add staff');
    }
  };

  const handleSaveStaffEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff || !editForm) return;
    setHrError(null);
    try {
      await onMutate(`/api/staff/${selectedStaff.id}`, 'PATCH', {
        role_id: editForm.role_id,
        designation: editForm.designation,
        department: editForm.department,
        shift_name: editForm.shift_name,
        biometric_id: editForm.biometric_id,
        basic_salary: Number(editForm.basic_salary) || 0,
        house_allowance: Number(editForm.house_allowance) || 0,
        medical_allowance: Number(editForm.medical_allowance) || 0,
        overtime_pay: Number(editForm.overtime_pay) || 0,
        bonus: Number(editForm.bonus) || 0,
        deduction: Number(editForm.deduction) || 0,
        advance_taken: Number(editForm.advance_taken) || 0,
        nid_number: editForm.nid_number,
        emergency_contact: editForm.emergency_contact,
        bank_account: editForm.bank_account,
      });
      setSelectedStaff(null);
      setEditForm(null);
      setHrNotice('Staff profile & compensation updated.');
      setTimeout(() => setHrNotice(null), 3000);
    } catch (err) {
      setHrError(err instanceof Error ? err.message : 'Failed to update staff');
    }
  };

  const handleRemoveStaff = async (id: string) => {
    setHrError(null);
    try {
      await onMutate(`/api/staff/${id}`, 'DELETE');
      setSelectedStaff(null);
      setConfirmDeleteId(null);
      setHrNotice('Staff member removed from active roster.');
      setTimeout(() => setHrNotice(null), 3000);
    } catch (err) {
      setHrError(err instanceof Error ? err.message : 'Failed to remove staff');
    }
  };

  const handleBiometricPunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setHrError(null);
    try {
      const res = (await onMutate('/api/attendance/biometric', 'POST', {
        biometric_id: bioTargetId,
        device_id: bioDeviceId,
        punch_type: bioPunchType,
        method: 'biometric',
      })) as { logEntry: { employee_name: string; punch_type: string; punch_time: string } };
      setHrNotice(
        `Biometric ${res.logEntry.punch_type.replace('_', ' ')} recorded for ${res.logEntry.employee_name} at ${res.logEntry.punch_time}.`
      );
      setTimeout(() => setHrNotice(null), 3500);
    } catch (err) {
      setHrError(err instanceof Error ? err.message : 'Biometric punch failed');
    }
  };

  if (mode === 'hr') {
    const totalNetPayroll = isSuperAdmin
      ? activeStaff.reduce((sum, m) => sum + calcNetSalary(m), 0)
      : 0;

    return (
      <div className="space-y-5">
        {/* Top HR Toolbar */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'staff', label: `Staff & Salaries (${activeStaff.length})` },
                { id: 'biometric', label: `Biometric Attendance (${state.attendance_logs.length})` },
                { id: 'leaves', label: `Leave Requests (${state.leave_requests.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setHrTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  hrTab === t.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 rounded-md text-xs font-mono">
              <Radio
                className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-600' : 'text-amber-600'}`}
              />
              <span className="text-slate-700">
                {wsConnected ? 'Staff WS Live' : 'Reconnecting'}
              </span>
            </div>

            {isSuperAdmin ? (
              <>
                <div className="text-xs text-slate-500">
                  Net Monthly Payroll:{' '}
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatMoney(totalNetPayroll, branch.currency)}
                  </span>
                </div>
                <button
                  onClick={() => {
                    setHrError(null);
                    setShowAddModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add Staff
                </button>
              </>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-md">
                <Lock className="w-3.5 h-3.5" />
                Salaries &amp; Staff Add/Remove require Super Admin
              </div>
            )}
          </div>
        </div>

        {staffLiveEvents.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono font-semibold text-emerald-700 shrink-0">
                LIVE STAFF &amp; BIOMETRIC STREAM
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-700 truncate">{staffLiveEvents[0].summary}</span>
              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                {formatTimeAgo(staffLiveEvents[0].timestamp)}
              </span>
            </div>
          </div>
        )}

        {hrError && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-4 py-2.5 rounded-lg">
            {hrError}
          </div>
        )}
        {hrNotice && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-4 py-2.5 rounded-lg">
            {hrNotice}
          </div>
        )}

        {/* TAB 1: STAFF DIRECTORY & SUPER ADMIN SALARY CONTROL */}
        {hrTab === 'staff' && (
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left px-4 py-3 font-medium">Employee</th>
                  <th className="text-left px-4 py-3 font-medium">Biometric ID</th>
                  <th className="text-left px-4 py-3 font-medium">Role &amp; Shift</th>
                  <th className="text-left px-4 py-3 font-medium">Live Attendance</th>
                  <th className="text-right px-4 py-3 font-medium">Basic Salary</th>
                  <th className="text-right px-4 py-3 font-medium">Net Payable</th>
                  <th className="text-right px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeStaff.map((member) => {
                  const netSalary = calcNetSalary(member);
                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {member.name}{' '}
                          <span className="font-mono text-[11px] text-slate-400">
                            {member.employee_code}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {member.designation} · {member.department} · {member.phone}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {member.biometric_id}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="font-medium text-slate-800">{member.role_name}</div>
                        <div>{member.shift_name}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span
                          className={`font-semibold uppercase ${
                            member.attendance_status === 'checked_in'
                              ? 'text-emerald-700'
                              : member.attendance_status === 'late'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {member.attendance_status.replace('_', ' ')}
                        </span>
                        <div className="font-mono text-[11px] text-slate-400">
                          {member.check_in_time ? `In ${member.check_in_time}` : 'Not punched'}{' '}
                          · {member.attendance_method.toUpperCase()}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-700">
                        {isSuperAdmin && !member.salary_redacted && member.basic_salary !== null ? (
                          formatMoney(member.basic_salary, branch.currency)
                        ) : (
                          <span className="text-slate-400">Restricted</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {isSuperAdmin && !member.salary_redacted && member.basic_salary !== null ? (
                          formatMoney(netSalary, branch.currency)
                        ) : (
                          <span className="text-slate-400 font-normal">Restricted</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {isSuperAdmin ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openDetails(member)}
                              className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                            >
                              Details &amp; Salary
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePrintPayslip(member)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 text-slate-700 rounded hover:bg-slate-50 cursor-pointer"
                              title="Print Payslip"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Payslip</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveStaff(member.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-red-200 text-red-700 rounded hover:bg-red-50 cursor-pointer"
                              title="Remove Staff"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">View Only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: BIOMETRIC ATTENDANCE TERMINALS & LIVE PUNCH LOGS */}
        {hrTab === 'biometric' && (
          <div className="space-y-5">
            {/* Connected Biometric Terminals */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {state.biometric_devices.map((dev) => (
                <div
                  key={dev.id}
                  className="bg-white border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Fingerprint className="w-4 h-4 text-slate-700" />
                      <span className="font-semibold text-sm text-slate-900">{dev.name}</span>
                      <span className="text-[11px] font-mono font-semibold text-emerald-700 uppercase">
                        {dev.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {dev.model} · {dev.location}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      IP {dev.ip_address} · Last Sync {formatTimeAgo(dev.last_sync_at)}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      onMutate('/api/attendance/biometric/sync', 'POST', { device_id: dev.id })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sync
                  </button>
                </div>
              ))}
            </div>

            {/* Biometric Device Punch Demo & Simulator */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Demo Biometric Attendance Terminal
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Simulate fingerprint/face punches in demo mode and auto-calculate late minutes &amp; overtime pay.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onMutate('/api/attendance/biometric/demo-batch', 'POST');
                      setHrNotice('Simulated batch biometric punches from ZKTeco terminal.');
                      setTimeout(() => setHrNotice(null), 3000);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    Simulate Batch Punches
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWebhookDocs((v) => !v)}
                    className="text-xs font-medium text-slate-600 border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    {showWebhookDocs ? 'Hide API Spec' : 'Device API Spec'}
                  </button>
                </div>
              </div>

              {showWebhookDocs && (
                <div className="bg-slate-950 text-slate-100 rounded-md p-4 text-xs font-mono space-y-1.5 overflow-x-auto">
                  <div className="text-slate-400">
                    # Optional webhook endpoint for physical ZKTeco / Hikvision terminals:
                  </div>
                  <div>POST /api/attendance/biometric</div>
                  <div className="text-emerald-300">
                    {`{ "biometric_id": "BIO-1003", "device_id": "dev-zk-1", "punch_type": "check_in", "method": "biometric" }`}
                  </div>
                </div>
              )}

              <form onSubmit={handleBiometricPunch} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Staff Biometric ID
                  </label>
                  <select
                    value={bioTargetId}
                    onChange={(e) => setBioTargetId(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                  >
                    {activeStaff.map((s) => (
                      <option key={s.id} value={s.biometric_id}>
                        {s.biometric_id} · {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Biometric Device
                  </label>
                  <select
                    value={bioDeviceId}
                    onChange={(e) => setBioDeviceId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  >
                    {state.biometric_devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Punch Direction
                  </label>
                  <select
                    value={bioPunchType}
                    onChange={(e) =>
                      setBioPunchType(e.target.value as 'auto' | 'check_in' | 'check_out')
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  >
                    <option value="auto">Auto Toggle (In / Out)</option>
                    <option value="check_in">Force Check-In</option>
                    <option value="check_out">Force Check-Out</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  Record Biometric Punch
                </button>
              </form>
            </div>

            {/* Biometric Attendance Logs Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
                Biometric Punch Logs
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="text-left px-4 py-2.5 font-medium">Date &amp; Time</th>
                    <th className="text-left px-4 py-2.5 font-medium">Employee</th>
                    <th className="text-left px-4 py-2.5 font-medium">Biometric ID</th>
                    <th className="text-left px-4 py-2.5 font-medium">Terminal</th>
                    <th className="text-left px-4 py-2.5 font-medium">Punch</th>
                    <th className="text-right px-4 py-2.5 font-medium">Late / OT</th>
                    <th className="text-right px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.attendance_logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                        {log.date} · {log.punch_time}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {log.employee_name}{' '}
                        <span className="text-xs font-mono text-slate-400">{log.employee_code}</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                        {log.biometric_id}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {log.device_name} · {log.method.toUpperCase()}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-semibold uppercase text-slate-800">
                        {log.punch_type.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600">
                        {log.late_minutes > 0
                          ? `${log.late_minutes}m late`
                          : log.overtime_minutes > 0
                          ? `+${log.overtime_minutes}m OT`
                          : '0m'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs font-semibold">
                        <span
                          className={
                            log.status_label === 'Late'
                              ? 'text-amber-700'
                              : log.status_label === 'Overtime'
                              ? 'text-sky-700'
                              : 'text-emerald-700'
                          }
                        >
                          {log.status_label}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: LEAVE REQUESTS */}
        {hrTab === 'leaves' && (
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
              Leave Management Queue
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left px-4 py-2.5 font-medium">Employee</th>
                  <th className="text-left px-4 py-2.5 font-medium">Type &amp; Dates</th>
                  <th className="text-left px-4 py-2.5 font-medium">Reason</th>
                  <th className="text-left px-4 py-2.5 font-medium">Status</th>
                  <th className="text-right px-4 py-2.5 font-medium">Approval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.leave_requests.map((lv) => (
                  <tr key={lv.id} className={focusedLeaveId === lv.id ? 'bg-amber-50/70' : ''}>
                    <td className="px-4 py-3 font-medium text-slate-900">{lv.employee_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {lv.leave_type} · {lv.from_date} to {lv.to_date}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{lv.reason}</td>
                    <td className="px-4 py-3 text-xs font-semibold uppercase text-slate-700">
                      {lv.status}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {lv.status === 'pending' && (
                        <>
                          <button
                            onClick={() =>
                              onMutate(`/api/leaves/${lv.id}`, 'PATCH', { status: 'approved' })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-600 text-white rounded cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Approve
                          </button>
                          <button
                            onClick={() =>
                              onMutate(`/api/leaves/${lv.id}`, 'PATCH', { status: 'rejected' })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-red-200 text-red-700 rounded cursor-pointer"
                          >
                            <X className="w-3 h-3" /> Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* MODAL: ADD STAFF (SUPER ADMIN ONLY) */}
        {showAddModal && isSuperAdmin && (
          <div
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setShowAddModal(false);
              }
            }}
            className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleAddStaff}
              className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Add New Staff Member &amp; Biometric Enrollment
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Creates employee profile, assigns biometric terminal ID, and sets salary structure.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Full Name *</label>
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Imran Hossain"
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Phone *</label>
                  <input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+880 17..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Email</label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="staff@restaurantos.bd"
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Biometric Device ID</label>
                  <input
                    value={newBioId}
                    onChange={(e) => setNewBioId(e.target.value)}
                    placeholder="Auto (e.g. BIO-1007)"
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">System Role *</label>
                  <select
                    value={newRoleId}
                    onChange={(e) => setNewRoleId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                  >
                    {state.roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Designation</label>
                  <input
                    value={newDesignation}
                    onChange={(e) => setNewDesignation(e.target.value)}
                    placeholder="e.g. Line Cook / Steward"
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Department</label>
                  <input
                    value={newDepartment}
                    onChange={(e) => setNewDepartment(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Shift</label>
                  <select
                    value={newShift}
                    onChange={(e) => setNewShift(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                  >
                    <option value="Morning (10:00 - 18:00)">Morning (10:00 - 18:00)</option>
                    <option value="Evening (15:00 - 23:00)">Evening (15:00 - 23:00)</option>
                    <option value="Full Split (11:00 - 22:00)">Full Split (11:00 - 22:00)</option>
                  </select>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <div className="text-xs font-semibold text-slate-800 mb-2">
                  Compensation &amp; Sensitive Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Basic Salary ({branch.currency})
                    </label>
                    <input
                      type="number"
                      value={newBasic}
                      onChange={(e) => setNewBasic(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      House Allowance ({branch.currency})
                    </label>
                    <input
                      type="number"
                      value={newHouse}
                      onChange={(e) => setNewHouse(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Medical Allowance ({branch.currency})
                    </label>
                    <input
                      type="number"
                      value={newMed}
                      onChange={(e) => setNewMed(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">NID Number</label>
                    <input
                      value={newNid}
                      onChange={(e) => setNewNid(e.target.value)}
                      placeholder="National ID"
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Emergency Contact
                    </label>
                    <input
                      value={newEmergency}
                      onChange={(e) => setNewEmergency(e.target.value)}
                      placeholder="Phone & relation"
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Bank / MFS Account
                    </label>
                    <input
                      value={newBank}
                      onChange={(e) => setNewBank(e.target.value)}
                      placeholder="City Bank / bKash"
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Create Staff Record
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MODAL: STAFF DETAILS, SALARY EDITOR & PAYSLIP (SUPER ADMIN ONLY) */}
        {selectedStaff && editForm && isSuperAdmin && (
          <div
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedStaff(null);
                setEditForm(null);
              }
            }}
            className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleSaveStaffEdit}
              className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {selectedStaff.name} · {selectedStaff.employee_code}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Joined {selectedStaff.joining_date} · Biometric ID {selectedStaff.biometric_id} · Late {selectedStaff.late_minutes}m · OT {selectedStaff.overtime_minutes}m
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStaff(null);
                    setEditForm(null);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Role</label>
                  <select
                    value={editForm.role_id}
                    onChange={(e) => setEditForm({ ...editForm, role_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md"
                  >
                    {state.roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Designation</label>
                  <input
                    value={editForm.designation}
                    onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Biometric ID</label>
                  <input
                    value={editForm.biometric_id}
                    onChange={(e) => setEditForm({ ...editForm, biometric_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono uppercase"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <div className="text-xs font-semibold text-slate-800 mb-2">
                  Monthly Salary &amp; Payslip Breakdown
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Basic Salary</label>
                    <input
                      type="number"
                      value={editForm.basic_salary}
                      onChange={(e) => setEditForm({ ...editForm, basic_salary: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">House Allow.</label>
                    <input
                      type="number"
                      value={editForm.house_allowance}
                      onChange={(e) => setEditForm({ ...editForm, house_allowance: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Medical Allow.</label>
                    <input
                      type="number"
                      value={editForm.medical_allowance}
                      onChange={(e) =>
                        setEditForm({ ...editForm, medical_allowance: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Overtime Pay</label>
                    <input
                      type="number"
                      value={editForm.overtime_pay}
                      onChange={(e) => setEditForm({ ...editForm, overtime_pay: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Bonus</label>
                    <input
                      type="number"
                      value={editForm.bonus}
                      onChange={(e) => setEditForm({ ...editForm, bonus: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Deduction (-)</label>
                    <input
                      type="number"
                      value={editForm.deduction}
                      onChange={(e) => setEditForm({ ...editForm, deduction: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono text-red-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Advance (-)</label>
                    <input
                      type="number"
                      value={editForm.advance_taken}
                      onChange={(e) => setEditForm({ ...editForm, advance_taken: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono text-amber-700"
                    />
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-2 flex flex-col justify-center">
                    <div className="text-[11px] text-slate-500">Net Payable</div>
                    <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                      {formatMoney(
                        Math.max(
                          0,
                          (Number(editForm.basic_salary) || 0) +
                            (Number(editForm.house_allowance) || 0) +
                            (Number(editForm.medical_allowance) || 0) +
                            (Number(editForm.overtime_pay) || 0) +
                            (Number(editForm.bonus) || 0) -
                            (Number(editForm.deduction) || 0) -
                            (Number(editForm.advance_taken) || 0)
                        ),
                        branch.currency
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">NID Number</label>
                  <input
                    value={editForm.nid_number}
                    onChange={(e) => setEditForm({ ...editForm, nid_number: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Emergency Contact</label>
                  <input
                    value={editForm.emergency_contact}
                    onChange={(e) =>
                      setEditForm({ ...editForm, emergency_contact: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Bank / MFS Account</label>
                  <input
                    value={editForm.bank_account}
                    onChange={(e) => setEditForm({ ...editForm, bank_account: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 no-print">
                <div className="flex items-center gap-2">
                  {confirmDeleteId === selectedStaff.id ? (
                    <button
                      type="button"
                      onClick={() => handleRemoveStaff(selectedStaff.id)}
                      className="px-3 py-2 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700 cursor-pointer"
                    >
                      Confirm Remove Staff
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedStaff.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove Staff
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handlePrintPayslip(selectedStaff, editForm)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Payslip
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStaff(null);
                      setEditForm(null);
                    }}
                    className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Dedicated Clean Printable Payslip Sheet Portal */}
        {printingPayslip &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              id="payslip-print-portal"
              className="hidden p-8 max-w-2xl mx-auto text-slate-900 bg-white"
            >
              <div className="border-b-2 border-slate-900 pb-4 mb-6 flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <img
                    src="/Restro%20Chef%20Hat%20Badge%20Logo.png"
                    alt="Restro"
                    className="w-12 h-12 object-contain"
                  />
                  <div>
                    <h1 className="text-xl font-bold tracking-tight">Restro</h1>
                    <p className="text-xs text-slate-600">
                      {branch.name} · {branch.address}
                    </p>
                    <p className="text-xs text-slate-500">Phone: {branch.phone}</p>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold uppercase tracking-wider">Employee Payslip</div>
                  <div className="text-xs font-mono text-slate-600 mt-1">
                    Pay Period: {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    Issued: {new Date().toISOString().slice(0, 10)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs border border-slate-300 rounded p-4 mb-6">
                <div className="space-y-1">
                  <div>
                    <span className="text-slate-500">Employee Name:</span>{' '}
                    <span className="font-semibold">{printingPayslip.name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Employee Code:</span>{' '}
                    <span className="font-mono font-semibold">{printingPayslip.employee_code}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Designation:</span>{' '}
                    <span>{printingPayslip.designation}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Department:</span>{' '}
                    <span>{printingPayslip.department}</span>
                  </div>
                </div>
                <div className="space-y-1">
                  <div>
                    <span className="text-slate-500">Biometric ID:</span>{' '}
                    <span className="font-mono font-semibold">{printingPayslip.biometric_id}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Joining Date:</span>{' '}
                    <span className="font-mono">{printingPayslip.joining_date}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Phone:</span>{' '}
                    <span className="font-mono">{printingPayslip.phone}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Payout Account:</span>{' '}
                    <span>{printingPayslip.bank_account || 'Cash / Branch Payroll'}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6 mb-6 text-xs">
                <div className="border border-slate-300 rounded overflow-hidden">
                  <div className="bg-slate-100 px-3 py-2 font-semibold border-b border-slate-300">
                    Earnings
                  </div>
                  <div className="divide-y divide-slate-200 px-3">
                    <div className="py-2 flex justify-between">
                      <span>Basic Salary</span>
                      <span className="font-mono font-medium">
                        {formatMoney(printingPayslip.basic_salary, branch.currency)}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span>House Allowance</span>
                      <span className="font-mono font-medium">
                        {formatMoney(printingPayslip.house_allowance, branch.currency)}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span>Medical Allowance</span>
                      <span className="font-mono font-medium">
                        {formatMoney(printingPayslip.medical_allowance, branch.currency)}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span>Overtime Pay</span>
                      <span className="font-mono font-medium">
                        {formatMoney(printingPayslip.overtime_pay, branch.currency)}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span>Bonus</span>
                      <span className="font-mono font-medium">
                        {formatMoney(printingPayslip.bonus, branch.currency)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border border-slate-300 rounded overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="bg-slate-100 px-3 py-2 font-semibold border-b border-slate-300">
                      Deductions
                    </div>
                    <div className="divide-y divide-slate-200 px-3">
                      <div className="py-2 flex justify-between">
                        <span>Late / Other Deductions</span>
                        <span className="font-mono font-medium">
                          -{formatMoney(printingPayslip.deduction, branch.currency)}
                        </span>
                      </div>
                      <div className="py-2 flex justify-between">
                        <span>Salary Advance Adjusted</span>
                        <span className="font-mono font-medium">
                          -{formatMoney(printingPayslip.advance_taken, branch.currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="bg-slate-50 border-t border-slate-300 p-3 flex justify-between items-center">
                    <span className="font-bold text-sm">NET PAYABLE</span>
                    <span className="font-mono text-base font-bold">
                      {formatMoney(printingPayslip.net_payable, branch.currency)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-12 pt-10 text-xs text-slate-600">
                <div className="border-t border-slate-400 pt-2 text-center">
                  Employee Signature ({printingPayslip.name})
                </div>
                <div className="border-t border-slate-400 pt-2 text-center">
                  Authorized By (Super Admin / Accounts)
                </div>
              </div>
            </div>,
            document.body
          )}
      </div>
    );
  }

  // Finance & Cash Register Mode
  const openSession = state.cash_sessions.find(
    (s) => s.branch_id === branch.id && s.status === 'open'
  );
  const closedSessions = state.cash_sessions.filter(
    (s) => s.branch_id === branch.id && s.status === 'closed'
  );

  const handleOpenDrawer = async (e: React.FormEvent) => {
    e.preventDefault();
    await onMutate('/api/cash-sessions/open', 'POST', {
      branch_id: branch.id,
      cashier_name: 'Nusrat Jahan',
      opening_cash: Number(openingCash) || 0,
    });
  };

  const handleCloseDrawer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSession) return;
    await onMutate(`/api/cash-sessions/${openSession.id}/close`, 'POST', {
      actual_cash: Number(actualCash || openSession.expected_cash),
    });
    setActualCash('');
  };

  const handleExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!amt) return;
    await onMutate('/api/expenses', 'POST', {
      branch_id: branch.id,
      category: expCategory,
      amount: amt,
      payment_source: expSource,
      note: expNote,
    });
    setExpAmount('');
    setExpNote('');
  };

  return (
    <div className="space-y-6">
      {/* Cash Register Reconciliation */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Cashier Register Session
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live drawer reconciliation: Opening + Cash Sales − Cash Expenses − Cash Refunds
              </p>
            </div>
            <Banknote className="w-5 h-5 text-slate-400" />
          </div>

          {openSession ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-slate-50 border border-slate-200 rounded-md p-4">
                <div>
                  <div className="text-[11px] text-slate-500">Opening Cash</div>
                  <div className="font-mono font-semibold text-sm tabular-nums text-slate-900 mt-0.5">
                    {formatMoney(openSession.opening_cash, branch.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Cash Sales</div>
                  <div className="font-mono font-semibold text-sm tabular-nums text-emerald-700 mt-0.5">
                    +{formatMoney(openSession.cash_sales, branch.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Cash Expenses</div>
                  <div className="font-mono font-semibold text-sm tabular-nums text-red-600 mt-0.5">
                    -{formatMoney(openSession.cash_expenses, branch.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Cash Refunds</div>
                  <div className="font-mono font-semibold text-sm tabular-nums text-amber-700 mt-0.5">
                    -{formatMoney(openSession.cash_refunds, branch.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Expected Cash</div>
                  <div className="font-mono font-bold text-sm tabular-nums text-slate-900 mt-0.5">
                    {formatMoney(openSession.expected_cash, branch.currency)}
                  </div>
                </div>
              </div>

              <form onSubmit={handleCloseDrawer} className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Counted Actual Cash in Drawer ({branch.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    placeholder={openSession.expected_cash.toFixed(2)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Close Shift Register
                </button>
              </form>
            </div>
          ) : (
            <form onSubmit={handleOpenDrawer} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Opening Cash Float ({branch.currency})
                </label>
                <input
                  type="number"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Open Cash Register
              </button>
            </form>
          )}

          {closedSessions.length > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-500 mb-2">Previous Closed Shifts</div>
              <div className="space-y-1.5 text-xs">
                {closedSessions.map((cs) => (
                  <div key={cs.id} className="flex justify-between font-mono text-slate-600">
                    <span>
                      {cs.cashier_name} · Expected {formatMoney(cs.expected_cash, branch.currency)}
                    </span>
                    <span>
                      Actual {formatMoney(cs.actual_cash || 0, branch.currency)} · Diff{' '}
                      <strong
                        className={
                          (cs.difference || 0) < 0 ? 'text-red-600' : 'text-emerald-700'
                        }
                      >
                        {formatMoney(cs.difference || 0, branch.currency)}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Log Daily Expense */}
        <form
          onSubmit={handleExpense}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit"
        >
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2">
            Record Daily Expense
          </h3>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
            >
              <option value="Kitchen Supplies">Kitchen Supplies</option>
              <option value="Utilities & Gas">Utilities &amp; Gas</option>
              <option value="Delivery Rider Fuel">Delivery Rider Fuel</option>
              <option value="Maintenance">Maintenance</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Amount ({branch.currency})
              </label>
              <input
                type="number"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Paid From</label>
              <select
                value={expSource}
                onChange={(e) => setExpSource(e.target.value as typeof expSource)}
                className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md"
              >
                <option value="cash_drawer">Cash Drawer</option>
                <option value="bank">Bank Account</option>
                <option value="bkash">bKash Merchant</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
            <input
              value={expNote}
              onChange={(e) => setExpNote(e.target.value)}
              placeholder="e.g. Fresh herbs / LPG cylinder"
              className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
          >
            Post Expense
          </button>
        </form>
      </div>

      {/* Expense Ledger */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Expense Ledger
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
              <th className="text-left px-4 py-2.5 font-medium">Date</th>
              <th className="text-left px-4 py-2.5 font-medium">Category</th>
              <th className="text-left px-4 py-2.5 font-medium">Note</th>
              <th className="text-left px-4 py-2.5 font-medium">Source</th>
              <th className="text-right px-4 py-2.5 font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {state.expenses
              .filter((e) => e.branch_id === branch.id)
              .map((exp) => (
                <tr key={exp.id}>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{exp.date}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{exp.category}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{exp.note}</td>
                  <td className="px-4 py-2.5 text-xs uppercase text-slate-600">
                    {exp.payment_source.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-red-600">
                    -{formatMoney(exp.amount, branch.currency)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
