import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Clock3, KeyRound, Plus, RefreshCw, Shield, UserRound, UserRoundX, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { API_BASE_URL, apiFetch } from '../api';
import { enablePushNotifications } from '../push';
import PasswordInput from '../components/PasswordInput';
import ConfirmModal from '../components/ConfirmModal';
import { PaginationBar, usePagination } from '../components/Pagination';
import { formatElapsedMinutes } from '../format';

type StaffAccount = {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  permissions?: string[];
  assignedFloors?: string[];
  assignedTableIds?: string[];
  lastLoginAt?: string;
  createdAt?: string;
};
type TableSummary = { _id: string; label: string; floor: string };
const MODULE_OPTIONS = ['Overview', 'Floor', 'Kitchen', 'Orders', 'Menu', 'Inventory', 'Billing', 'Team', 'Reports', 'Website'];
type GuestCall = { _id: string; label: string; floor: string; seats: number; callAt?: string; assignedStaffIds?: string[] };
type CashRequest = { _id: string; orderNumber: string; total: number; tableId?: { label?: string }; updatedAt?: string };

function currentRole() {
  return localStorage.getItem('dinecore-role') || 'staff';
}

export default function TeamManagement({
  websiteEnabled = false,
  assignedFloors = [],
  assignedTableIds = [],
}: {
  websiteEnabled?: boolean;
  assignedFloors?: string[];
  assignedTableIds?: string[];
}) {
  const availableModules = useMemo(
    () => (websiteEnabled ? MODULE_OPTIONS : MODULE_OPTIONS.filter((m) => m !== 'Website')),
    [websiteEnabled],
  );
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const staffPagination = usePagination(staff, 10);
  const [tablesList, setTablesList] = useState<TableSummary[]>([]);
  const [floorsList, setFloorsList] = useState<string[]>([]);
  const [calls, setCalls] = useState<GuestCall[]>([]);
  const hasOwnAssignments = assignedFloors.length > 0 || assignedTableIds.length > 0;
  const [showAllCalls, setShowAllCalls] = useState(false);
  const [cashRequests, setCashRequests] = useState<CashRequest[]>([]);
  const [showInvite, setShowInvite] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffAccount | null>(null);
  const [memberPerms, setMemberPerms] = useState<string[]>([]);
  const [memberFloors, setMemberFloors] = useState<string[]>([]);
  const [memberTables, setMemberTables] = useState<string[]>([]);
  const [savingPerms, setSavingPerms] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'staff' });
  const [error, setError] = useState('');
  const [confirmTogglePerson, setConfirmTogglePerson] = useState<StaffAccount | null>(null);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const actorRole = useMemo(currentRole, []);
  const token = localStorage.getItem('dinecore-token') || '';
  const selfId = useMemo(() => localStorage.getItem('dinecore-user-id') || '', []);
  const canAdminister = ['hotel-superadmin', 'hotel-admin', 'admin'].includes(actorRole);
  const roleOptions = ['hotel-superadmin', 'admin'].includes(actorRole)
    ? ['hotel-admin', 'manager', 'staff', 'kitchen']
    : actorRole === 'hotel-admin' ? ['manager', 'staff', 'kitchen'] : ['staff', 'kitchen'];

  const load = async () => {
    setLoading(true);
    try {
      const [team, requests, cash, tablesRes] = await Promise.all([
        apiFetch<{ staff: StaffAccount[] }>('/auth/staff'),
        apiFetch<{ calls: GuestCall[] }>('/orders/calls'),
        apiFetch<{ requests: CashRequest[] }>('/payments/cash-requests'),
        canAdminister ? apiFetch<{ tables: TableSummary[]; floors?: string[] }>('/tables') : Promise.resolve({ tables: [] as TableSummary[], floors: [] as string[] }),
      ]);
      setStaff(team.staff);
      setCalls(requests.calls);
      setCashRequests(cash.requests);
      setTablesList(tablesRes.tables || []);
      setFloorsList(tablesRes.floors || [...new Set((tablesRes.tables || []).map((t) => t.floor).filter(Boolean))]);
      setError('');
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load team details.'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    void load();
    const socket = io(API_BASE_URL.replace(/\/api\/?$/, ''), { withCredentials: true, transports: ['websocket', 'polling'] });
    socket.on('table:help', (call: { tableId: string; label: string; callAt?: string }) => {
      setCalls((current) => current.some((entry) => entry._id === call.tableId) ? current : [{ _id: call.tableId, label: call.label, floor: 'Main dining room', seats: 0, callAt: call.callAt }, ...current]);
    });
    socket.on('table:call-updated', (call: { tableId: string; status: string }) => {
      if (call.status === 'resolved') setCalls((current) => current.filter((entry) => entry._id !== call.tableId));
    });
    socket.on('cash:request', () => void load());
    socket.on('billing:settled', (event: { orderId: string }) => setCashRequests((current) => current.filter((request) => request._id !== event.orderId)));
    return () => { socket.disconnect(); };
  }, []);

  const invite = async () => {
    try {
      await apiFetch('/auth/staff', { method: 'POST', token, body: form });
      setForm({ name: '', email: '', password: '', role: roleOptions[0] || 'staff' });
      setShowInvite(false);
      setNotice('Staff account created');
      await load();
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Account could not be created.'); }
  };
  const changeActive = async (person: StaffAccount) => {
    try {
      await apiFetch(`/auth/staff/${person.id}`, { method: 'PATCH', token, body: { active: !person.active } });
      setEditingMember((cur) => (cur && cur.id === person.id ? { ...cur, active: !person.active } : cur));
      setNotice(`${person.name} ${person.active ? 'deactivated' : 'reactivated'}`);
      await load();
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Account could not be updated.'); }
  };
  const resetPassword = async (person: StaffAccount) => {
    const password = window.prompt(`New password for ${person.name} (10+ characters)`);
    if (!password) return;
    try {
      await apiFetch(`/auth/staff/${person.id}/reset-password`, { method: 'POST', token, body: { password } });
      setNotice('Password reset and active sessions revoked');
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Password could not be reset.'); }
  };
  const resolveCall = async (call: GuestCall) => {
    try {
      await apiFetch(`/orders/calls/${call._id}`, { method: 'PATCH', token, body: { status: 'resolved' } });
      setCalls((current) => current.filter((entry) => entry._id !== call._id));
      setNotice(`${call.label} marked assisted`);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Call could not be resolved.'); }
  };
  const confirmCash = async (request: CashRequest) => {
    try {
      await apiFetch(`/payments/cash-requests/${request._id}/confirm`, { method: 'POST', token, body: {} });
      setCashRequests((current) => current.filter((item) => item._id !== request._id));
      setNotice(`${request.orderNumber} cash payment recorded`);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Cash payment could not be recorded.'); }
  };
  const enableAlerts = async () => {
    try { await enablePushNotifications('/auth/push-subscriptions', token); setPushEnabled(true); setNotice('Staff order alerts enabled'); }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not enable alerts.'); }
  };
  const openMemberPermissions = (person: StaffAccount) => {
    if (!canAdminister) return;
    setEditingMember(person);
    const isAdminAccount = ['hotel-superadmin', 'hotel-admin', 'admin'].includes(person.role);
    const initial =
      person.id === selfId && isAdminAccount
        ? availableModules
        : person.permissions && person.permissions.length
          ? person.permissions
          : availableModules;
    setMemberPerms(initial.filter((m) => availableModules.includes(m)));
    setMemberFloors(person.assignedFloors || []);
    setMemberTables(person.assignedTableIds || []);
    setError('');
  };
  const isEditingSelf = Boolean(editingMember && editingMember.id === selfId);
  const isProtectedSuperadmin = Boolean(
    editingMember &&
    ['hotel-superadmin', 'admin'].includes(editingMember.role) &&
    !['hotel-superadmin', 'admin'].includes(actorRole),
  );
  const isReadOnlyAccess = isEditingSelf || isProtectedSuperadmin;
  const saveMemberPermissions = async () => {
    if (!editingMember || isReadOnlyAccess) return;
    if (memberPerms.length === 0) return setError('Select at least one section for this teammate.');
    setSavingPerms(true);
    try {
      const [permRes, assignRes] = await Promise.all([
        apiFetch<{ permissions: string[] }>(`/auth/staff/${editingMember.id}/permissions`, {
          method: 'PATCH',
          token,
          body: { permissions: memberPerms },
        }),
        apiFetch<{ assignedFloors: string[]; assignedTableIds: string[] }>(`/auth/staff/${editingMember.id}/assignments`, {
          method: 'PATCH',
          token,
          body: { assignedFloors: memberFloors, assignedTableIds: memberTables },
        }),
      ]);
      setStaff((cur) =>
        cur.map((s) =>
          s.id === editingMember.id
            ? { ...s, permissions: permRes.permissions, assignedFloors: assignRes.assignedFloors, assignedTableIds: assignRes.assignedTableIds }
            : s,
        ),
      );
      setEditingMember(null);
      setNotice(`Updated workspace access & table assignments for ${editingMember.name}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update permissions.');
    } finally {
      setSavingPerms(false);
    }
  };
  const visibleCalls = useMemo(() => {
    if (!hasOwnAssignments || showAllCalls) return calls;
    return calls.filter(
      (call) =>
        assignedTableIds.includes(call._id) ||
        assignedFloors.some((f) => f.toLowerCase() === (call.floor || '').toLowerCase()),
    );
  }, [calls, hasOwnAssignments, showAllCalls, assignedTableIds, assignedFloors]);

  return <div className="space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">PEOPLE & SERVICE</p><h1 className="m-0 font-display text-3xl font-extrabold">Team & guest requests</h1><p className="mb-0 mt-1 text-sm text-ink/55">Control access and respond to table calls from one place.</p></div><div className="flex gap-2"><button onClick={() => void load()} className="grid h-10 w-10 place-items-center rounded-lg border border-ink/10 bg-white" aria-label="Refresh team"><RefreshCw size={16} /></button>{canAdminister && <button onClick={() => { setError(''); setShowInvite(true); }} className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white"><Plus size={16} />Add teammate</button>}</div></header>
    <button onClick={() => void enableAlerts()} className="flex items-center gap-2 rounded-lg border border-ink/10 bg-white px-3 py-2 text-[10px] font-bold text-ink/65"><Bell size={14} />{pushEnabled ? 'Alerts enabled' : 'Enable push alerts'}</button>
    {error && <div role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</div>}
    {notice && <div role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</div>}
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]"><section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><div className="flex items-center justify-between border-b border-ink/5 p-4"><div><h2 className="m-0 text-sm font-bold">Hotel team</h2><p className="mb-0 mt-1 text-[10px] text-ink/50">{staff.filter((person) => person.active).length} active accounts · {canAdminister ? 'click any teammate to manage section access' : 'view-only team directory'}</p></div><span className="rounded-full bg-leaf px-2.5 py-1 text-[9px] font-bold text-moss">{staff.length} accounts</span></div>{loading ? <div className="space-y-2.5 p-4">{[1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3"><span className="skeleton h-9 w-9 rounded-full" /><div className="flex-1 space-y-1.5"><span className="skeleton block h-3.5 w-36 rounded" /><span className="skeleton block h-2.5 w-48 rounded" /></div><span className="skeleton h-5 w-16 rounded-full" /></div>)}</div> : <><div className="divide-y divide-ink/5">{staffPagination.pagedItems.map((person) => <div key={person.id} onClick={() => openMemberPermissions(person)} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${canAdminister ? 'cursor-pointer hover:bg-paper/60' : ''}`}><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-[10px] font-bold">{person.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span><div className="min-w-0 flex-1"><b className="block truncate text-xs">{person.name}</b><small className="block truncate text-[10px] text-ink/50">{person.email}</small></div>{canAdminister && person.permissions && <span className="hidden rounded-full bg-leaf/70 px-2 py-0.5 text-[9px] font-semibold text-moss sm:inline">{person.permissions.filter((p) => availableModules.includes(p)).length >= availableModules.length ? 'Full access' : `${person.permissions.filter((p) => availableModules.includes(p)).length} sections`}</span>}<span className="rounded-full bg-paper px-2.5 py-1 text-[9px] font-bold capitalize">{person.role.replace(/-/g, ' ')}</span><span className={`hidden text-[9px] font-semibold sm:block ${person.active ? 'text-moss' : 'text-coral'}`}>{person.active ? 'Active' : 'Disabled'}</span>{canAdminister && person.id !== selfId && <div className="flex gap-1" onClick={(e) => e.stopPropagation()}><button title="Reset password" aria-label={`Reset ${person.name} password`} onClick={() => void resetPassword(person)} className="grid h-8 w-8 place-items-center rounded-md text-ink/50 hover:bg-paper"><KeyRound size={15} /></button><button title={person.active ? 'Deactivate' : 'Reactivate'} aria-label={`${person.active ? 'Deactivate' : 'Reactivate'} ${person.name}`} onClick={() => setConfirmTogglePerson(person)} className="grid h-8 w-8 place-items-center rounded-md text-ink/50 hover:bg-paper">{person.active ? <UserRoundX size={15} /> : <UserRound size={15} />}</button></div>}</div>)}</div><PaginationBar page={staffPagination.page} totalPages={staffPagination.totalPages} totalItems={staffPagination.totalItems} pageSize={staffPagination.pageSize} onPageChange={staffPagination.setPage} onPageSizeChange={staffPagination.setPageSize} /></>}</section>
      <aside className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel"><div className="flex items-center justify-between gap-2"><div><h2 className="m-0 text-sm font-bold">Table requests</h2><p className="mb-0 mt-1 text-[10px] text-ink/50">{hasOwnAssignments && !showAllCalls ? 'Your assigned tables' : 'Live guest calls for a waiter'}</p></div><div className="flex items-center gap-1.5">{hasOwnAssignments && <button type="button" onClick={() => setShowAllCalls((v) => !v)} className="rounded-md border border-ink/15 px-2 py-1 text-[10px] font-bold hover:bg-paper">{showAllCalls ? 'My tables' : 'All tables'}</button>}<span className="grid h-8 w-8 place-items-center rounded-lg bg-orange-50 text-coral"><Bell size={16} /></span></div></div><div className="mt-4 space-y-2">{visibleCalls.map((call) => <article key={call._id} className="rounded-lg border border-orange-100 bg-orange-50/50 p-3"><div className="flex justify-between"><b className="text-xs">{call.label}</b><Clock3 size={14} className="text-coral" /></div><small className="mt-1 block text-[10px] text-ink/55">{call.floor} · {call.seats} seats · {call.callAt ? `${formatElapsedMinutes(Math.max(1, Math.floor((Date.now() - new Date(call.callAt).getTime()) / 60000)))} ago` : 'Just now'}</small><button onClick={() => void resolveCall(call)} className="mt-3 flex items-center gap-1 rounded-md bg-ink px-3 py-2 text-[10px] font-bold text-white"><Check size={13} />Mark assisted</button></article>)}{visibleCalls.length === 0 && <div className="rounded-lg bg-paper p-5 text-center"><span className="mx-auto grid h-9 w-9 place-items-center rounded-lg bg-leaf text-moss"><Check size={17} /></span><p className="mb-0 mt-2 text-xs font-semibold">No open calls</p><small className="text-[10px] text-ink/50">New table requests appear here live.</small></div>}</div></aside></div>
    {cashRequests.length > 0 && <section className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel"><div className="mb-3"><h2 className="m-0 text-sm font-bold">Cash collection requests</h2><p className="mb-0 mt-1 text-[10px] text-ink/50">Confirm only after cash is physically received.</p></div><div className="grid gap-2 sm:grid-cols-2">{cashRequests.map((request) => <div key={request._id} className="flex items-center gap-3 rounded-lg bg-paper p-3"><span className="min-w-0 flex-1"><b className="block text-xs">{request.tableId?.label || 'Table'} · {request.orderNumber}</b><small className="text-[10px] text-ink/50">₹{request.total.toLocaleString('en-IN')}</small></span><button onClick={() => void confirmCash(request)} className="rounded-md bg-ink px-3 py-2 text-[9px] font-bold text-white">Cash received</button></div>)}</div></section>}
    {showInvite && <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4"><section className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl"><header className="mb-4 flex justify-between"><div><p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">HOTEL ACCESS</p><h2 className="m-0 font-display text-xl font-extrabold">Add teammate</h2></div><button onClick={() => setShowInvite(false)} aria-label="Close"><X size={18} /></button></header><div className="space-y-3"><label className="block text-[10px] font-bold">Full name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><label className="block text-[10px] font-bold">Work email<input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><label className="block text-[10px] font-bold">Temporary password<PasswordInput value={form.password} onChange={(value) => setForm({ ...form, password: value })} placeholder="10+ characters" /></label><label className="block text-[10px] font-bold">Access role<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs">{roleOptions.map((role) => <option value={role} key={role}>{role.replace(/-/g, ' ')}</option>)}</select></label></div><p className="my-3 flex items-center gap-2 text-[9px] text-ink/50"><Shield size={13} />This account only sees this hotel workspace.</p><button onClick={() => void invite()} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-ink py-3 text-xs font-bold text-white"><Plus size={15} />Create account</button></section></div>}
    {editingMember && (
      <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
        <section className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
          <header className="mb-4 flex items-start justify-between">
            <div>
              <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">SECTION ACCESS</p>
              <h2 className="m-0 font-display text-xl font-extrabold">{editingMember.name}</h2>
              <p className="mb-0 mt-0.5 text-xs text-ink/55">{editingMember.email} · {editingMember.role.replace(/-/g, ' ')}</p>
            </div>
            <button onClick={() => setEditingMember(null)} aria-label="Close"><X size={18} /></button>
          </header>
          <p className="mb-3 text-xs text-ink/65">
            {isEditingSelf
              ? 'You have full workspace access. Admins cannot edit their own section access.'
              : isProtectedSuperadmin
                ? 'Only a hotel superadmin can modify another superadmin account.'
                : 'Choose which workspace sections this teammate can see and manage:'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {availableModules.map((mod) => {
              const checked = memberPerms.includes(mod);
              return (
                <label key={mod} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${isReadOnlyAccess ? 'cursor-default opacity-80' : 'cursor-pointer'} ${checked ? 'border-moss bg-leaf/50 text-moss' : 'border-ink/10'}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isReadOnlyAccess}
                    onChange={() => {
                      if (isReadOnlyAccess) return;
                      setMemberPerms((cur) =>
                        checked ? cur.filter((m) => m !== mod) : [...cur, mod],
                      );
                    }}
                  />
                  {mod}
                </label>
              );
            })}
          </div>
          {(floorsList.length > 0 || tablesList.length > 0) && (
            <div className="mt-4 space-y-3 border-t border-ink/10 pt-4">
              {floorsList.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-moss">Assigned floors / sections</p>
                  <div className="flex flex-wrap gap-1.5">
                    {floorsList.map((fl) => {
                      const checked = memberFloors.includes(fl);
                      return (
                        <label key={fl} className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${isReadOnlyAccess ? 'cursor-default opacity-80' : 'cursor-pointer'} ${checked ? 'border-moss bg-leaf/50 text-moss' : 'border-ink/10'}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isReadOnlyAccess}
                            onChange={() => {
                              if (isReadOnlyAccess) return;
                              setMemberFloors((cur) =>
                                checked ? cur.filter((f) => f !== fl) : [...cur, fl],
                              );
                            }}
                          />
                          {fl}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              {tablesList.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-moss">Assigned specific tables</p>
                  <div className="grid max-h-32 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                    {tablesList.map((tbl) => {
                      const checked = memberTables.includes(tbl._id);
                      return (
                        <label key={tbl._id} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold ${isReadOnlyAccess ? 'cursor-default opacity-80' : 'cursor-pointer'} ${checked ? 'border-moss bg-leaf/50 text-moss' : 'border-ink/10'}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isReadOnlyAccess}
                            onChange={() => {
                              if (isReadOnlyAccess) return;
                              setMemberTables((cur) =>
                                checked ? cur.filter((t) => t !== tbl._id) : [...cur, tbl._id],
                              );
                            }}
                          />
                          <span className="truncate">{tbl.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
          {editingMember.id !== selfId && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-ink/10 pt-4">
              <button
                type="button"
                onClick={() => void resetPassword(editingMember)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-ink/15 px-3 py-2 text-xs font-bold hover:bg-paper"
              >
                <KeyRound size={14} /> Reset password
              </button>
              <button
                type="button"
                onClick={() => setConfirmTogglePerson(editingMember)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold ${editingMember.active
                  ? 'border-coral/30 text-coral hover:bg-orange-50'
                  : 'border-moss/30 text-moss hover:bg-leaf/40'
                  }`}
              >
                {editingMember.active ? <UserRoundX size={14} /> : <UserRound size={14} />}
                {editingMember.active ? 'Deactivate staff' : 'Reactivate staff'}
              </button>
            </div>
          )}
          <footer className="mt-4 flex justify-end gap-2">
            {isReadOnlyAccess ? (
              <button onClick={() => setEditingMember(null)} className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white">Close</button>
            ) : (
              <>
                <button onClick={() => setEditingMember(null)} className="rounded-lg border border-ink/15 px-4 py-2 text-xs font-bold">Cancel</button>
                <button disabled={savingPerms} onClick={() => void saveMemberPermissions()} className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {savingPerms ? 'Saving…' : 'Save access'}
                </button>
              </>
            )}
          </footer>
        </section>
      </div>
    )}
    <ConfirmModal
      open={Boolean(confirmTogglePerson)}
      title={confirmTogglePerson?.active ? 'Deactivate teammate?' : 'Reactivate teammate?'}
      message={
        confirmTogglePerson?.active
          ? `${confirmTogglePerson.name} will be signed out and unable to access the workspace until reactivated.`
          : `${confirmTogglePerson?.name} will regain access to the workspace.`
      }
      confirmLabel={confirmTogglePerson?.active ? 'Deactivate' : 'Reactivate'}
      destructive={Boolean(confirmTogglePerson?.active)}
      onCancel={() => setConfirmTogglePerson(null)}
      onConfirm={() => {
        if (confirmTogglePerson) void changeActive(confirmTogglePerson);
        setConfirmTogglePerson(null);
      }}
    />
  </div>;
}