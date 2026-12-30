import { fingerprint, getDoc, importDoc, transport, withoutSync, workflowActions, type Transport } from './erp';
import { entriesOf, scopeOf, toServerTime, type AppState, type Entry } from './model';
import { store } from './store';

/** Months and days follow the ERPNext time zone, like the timesheets themselves. */
export const serverDay = (ms: number, timezone: string) => toServerTime(ms, timezone).slice(0, 10);
export const serverMonth = (ms: number, timezone: string) => serverDay(ms, timezone).slice(0, 7);
export function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index - 1 + delta, 1)).toISOString().slice(0, 7);
}
export const billed = (entries: Entry[]) => entries.reduce((sum, e) => sum + (e.remote?.docstatus === 2 ? 0 : e.end - e.start), 0);

export function monthProjects(s: AppState, month: string): { id: string; total: number }[] {
  const totals = new Map<string, Entry[]>();
  for (const e of entriesOf(s)) if (serverMonth(e.start, s.timezone) === month) totals.set(e.project, [...(totals.get(e.project) ?? []), e]);
  return [...totals].map(([id, entries]) => ({ id, total: billed(entries) })).sort((a, b) => b.total - a.total);
}

/** Timesheets in the same state, so that one action applies to all of them. */
export type SheetGroup = { key: string; names: string[]; total: number; docstatus: number; workflow?: string; locked: boolean; mixed: boolean };
export function sheetGroups(s: AppState, month: string, project: string): SheetGroup[] {
  const inside = (e: Entry) => e.project === project && serverMonth(e.start, s.timezone) === month;
  const own = s.entries.filter(e => e.scope === scopeOf(s) && e.remote);
  const groups = new Map<string, SheetGroup>();
  for (const name of new Set(own.filter(inside).map(e => e.remote!.name))) {
    const rows = own.filter(e => e.remote!.name === name);
    const { docstatus, workflow, locked = false } = rows[0].remote!;
    const mixed = docstatus === 0 && !rows.every(inside);
    const key = JSON.stringify([docstatus, workflow, locked, mixed]);
    const group = groups.get(key) ?? { key, names: [], total: 0, docstatus, workflow, locked, mixed };
    group.names.push(name);
    group.total += rows.filter(inside).reduce((sum, e) => sum + e.end - e.start, 0);
    groups.set(key, group);
  }
  return [...groups.values()].map(g => ({ ...g, names: g.names.sort() })).sort((a, b) => a.docstatus - b.docstatus || a.key.localeCompare(b.key));
}

export function submitBlocker(s: AppState, month: string, project: string): string | null {
  const inside = (e: { project: string; start: number }) => e.project === project && serverMonth(e.start, s.timezone) === month;
  const own = s.entries.filter(e => e.scope === scopeOf(s));
  const names = new Set(own.filter(e => e.remote && inside(e)).map(e => e.remote!.name));
  if (s.timer && inside(s.timer)) return 'Stoppe zuerst den laufenden Timer.';
  if (own.some(e => e.status !== 'synced' && (inside(e) || (e.remote && names.has(e.remote.name))))) return 'Einreichen geht erst, wenn alle Einträge des Monats abgeglichen sind.';
  return null;
}

/** Actions for a group of drafts: the workflow decides, otherwise a plain submit. */
export async function groupActions(group: SheetGroup, api: Transport = transport): Promise<string[]> {
  const s = store.get();
  if (!s.connection || group.docstatus !== 0 || group.locked || group.mixed) return [];
  if (!group.workflow) return ['Einreichen'];
  return await workflowActions(s.connection, await getDoc(s.connection, group.names[0], api), api) ?? [];
}

export async function submitGroup(month: string, project: string, key: string, action: string, api: Transport = transport): Promise<void> {
  // Flush queued local changes before checking.
  await store.update(s => s);
  await withoutSync(async () => {
    const s = store.get();
    const { connection, profile, timezone } = s;
    if (!connection || !profile) throw new Error('ERPNext ist nicht verbunden.');
    const blocker = submitBlocker(s, month, project);
    if (blocker) throw new Error(blocker);
    const outdated = 'Das Timesheet hat sich geändert. Bitte neu abgleichen und noch einmal prüfen.';
    const group = sheetGroups(s, month, project).find(g => g.key === key);
    if (!group || group.docstatus !== 0 || group.locked || group.mixed) throw new Error(outdated);
    const ctx = { connection, profile, timezone, api };
    for (const name of group.names) {
      const doc = await getDoc(connection, name, api);
      const shown = s.entries.filter(e => e.scope === scopeOf(s) && e.remote?.name === name);
      if (doc.owner !== profile.user || doc.employee !== profile.employee) throw new Error('Das Timesheet gehört nicht zum verbundenen ERPNext-Benutzer.');
      // Submit only what the user has seen.
      if (doc.docstatus !== 0 || (doc.workflow_state || undefined) !== (group.workflow || undefined) || doc.time_logs.length !== shown.length
        || !doc.time_logs.every(row => shown.some(e => e.remote!.row === row.name && e.remote!.base === fingerprint(row)))) throw new Error(outdated);
      let failure: unknown;
      try {
        if (group.workflow) await api(connection, 'POST', 'api/method/frappe.model.workflow.apply_workflow', { doc, action });
        else await api(connection, 'POST', 'api/method/frappe.client.submit', { doc });
      } catch (error) { failure = error; }
      // The response may be lost although ERPNext submitted, so the server state decides.
      let latest;
      try { latest = await getDoc(connection, name, api); } catch (error) { throw failure ?? error; }
      await importDoc(ctx, latest);
      if (failure && latest.docstatus === doc.docstatus && latest.workflow_state === doc.workflow_state) throw failure;
    }
  });
}
