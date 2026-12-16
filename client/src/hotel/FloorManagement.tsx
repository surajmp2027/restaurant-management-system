import { useEffect, useMemo, useState } from "react";
import { Box, Check, Copy, FolderKanban, Grid2X2, KeyRound, Pencil, Plus, QrCode, RotateCcw, Trash2, Users, X } from "lucide-react";
import { apiFetch } from "../api";
import { useLanguage } from "../i18n";
import WaitlistPanel from "./WaitlistPanel";

export type FloorTable = {
  id: number;
  apiId?: string;
  label: string;
  seats: number;
  floor: string;
  state: "Available" | "Seated" | "Needs help" | "Ready" | "Cleaning";
  positionX: number;
  positionY: number;
  tablePin?: string;
  callAt?: string;
};
type Draft = {
  label: string;
  seats: string;
  floor: string;
  state: FloorTable["state"];
};
const emptyDraft: Draft = {
  label: "",
  seats: "2",
  floor: "Main dining room",
  state: "Available",
};
const token = () => localStorage.getItem("dinecore-token") || "";

export default function FloorManagement({
  tables,
  onTablesChange,
  notify,
  openQrs,
  assignedFloors = [],
  assignedTableIds = [],
  focusTableId = null,
}: {
  tables: FloorTable[];
  onTablesChange: (updater: (current: FloorTable[]) => FloorTable[]) => void;
  notify: (message: string, onUndo?: () => void) => void;
  openQrs?: () => void;
  assignedFloors?: string[];
  assignedTableIds?: string[];
  focusTableId?: string | null;
}) {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [addOpen, setAddOpen] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeFloor, setActiveFloor] = useState("");
  const [targetTableId, setTargetTableId] = useState("");
  const [savedFloors, setSavedFloors] = useState<string[]>([]);
  const [sectionManagerOpen, setSectionManagerOpen] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");
  const [renamingSection, setRenamingSection] = useState<{ oldName: string; newName: string } | null>(null);
  const [sectionError, setSectionError] = useState("");
  const [staffList, setStaffList] = useState<{ id: string; name: string; role: string; active: boolean; assignedFloors?: string[]; assignedTableIds?: string[] }[]>([]);
  const [savingAssignees, setSavingAssignees] = useState(false);
  const hasOwnAssignments = assignedFloors.length > 0 || assignedTableIds.length > 0;
  const [showAllTables, setShowAllTables] = useState(false);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const [tilt, setTilt] = useState(58);
  const [yaw, setYaw] = useState(-32);
  const [zoom, setZoom] = useState(1);
  const [orbiting, setOrbiting] = useState<{ x: number; y: number; tilt: number; yaw: number } | null>(null);
  const canEdit = roleCanEdit();
  useEffect(() => {
    void apiFetch<{ tables: Record<string, unknown>[]; floors?: string[] }>("/tables", { token: token() })
      .then((res) => {
        if (res.floors && res.floors.length > 0) setSavedFloors(res.floors);
      })
      .catch(() => { });
    if (canEdit) {
      void apiFetch<{ staff: { id: string; name: string; role: string; active: boolean; assignedFloors?: string[]; assignedTableIds?: string[] }[] }>("/auth/staff", { token: token() })
        .then((res) => setStaffList((res.staff || []).filter((s) => s.active)))
        .catch(() => { });
    }
  }, [canEdit]);
  const floors = useMemo(() => {
    const merged = [...savedFloors];
    for (const table of tables) {
      if (table.floor && !merged.some((f) => f.toLowerCase() === table.floor.toLowerCase())) {
        merged.push(table.floor);
      }
    }
    return merged.length > 0 ? merged : ["Main dining room"];
  }, [savedFloors, tables]);
  const createFloorSection = async (name: string): Promise<string | null> => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const res = await apiFetch<{ floors: string[] }>("/tables/floors", {
        method: "POST",
        token: token(),
        body: { name: trimmed },
      });
      setSavedFloors(res.floors);
      setSectionError("");
      notify(`Section "${trimmed}" added`);
      return trimmed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not add section.";
      setSectionError(msg);
      setError(msg);
      return null;
    }
  };
  const saveRenameSection = async () => {
    if (!renamingSection) return;
    const newName = renamingSection.newName.trim();
    if (!newName) return setSectionError("Section name cannot be empty.");
    try {
      const res = await apiFetch<{ floors: string[] }>("/tables/floors", {
        method: "PATCH",
        token: token(),
        body: { oldName: renamingSection.oldName, newName },
      });
      setSavedFloors(res.floors);
      onTablesChange((cur) =>
        cur.map((tItem) => (tItem.floor === renamingSection.oldName ? { ...tItem, floor: newName } : tItem)),
      );
      if (activeFloor === renamingSection.oldName) setActiveFloor(newName);
      setRenamingSection(null);
      setSectionError("");
      notify(`Section renamed to "${newName}"`);
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : "Could not rename section.");
    }
  };
  const deleteFloorSection = async (name: string) => {
    try {
      const res = await apiFetch<{ floors: string[] }>("/tables/floors", {
        method: "DELETE",
        token: token(),
        body: { name },
      });
      setSavedFloors(res.floors);
      const fallback = res.floors[0] || "Main dining room";
      onTablesChange((cur) =>
        cur.map((tItem) => (tItem.floor === name ? { ...tItem, floor: fallback } : tItem)),
      );
      if (activeFloor === name) setActiveFloor(fallback);
      setSectionError("");
      notify(`Section "${name}" removed`);
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : "Could not delete section.");
    }
  };
  const floor = activeFloor || floors[0] || "Main dining room";
  const floorTables = tables.filter((table) => {
    if (table.floor !== floor) return false;
    if (!hasOwnAssignments || showAllTables) return true;
    return (
      (table.apiId && assignedTableIds.includes(table.apiId)) ||
      assignedFloors.some((f) => f.toLowerCase() === (table.floor || "").toLowerCase())
    );
  });
  const selected = tables.find((table) => table.apiId === selectedId) || null;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [stateStartedAt, setStateStartedAt] = useState<Record<string, number>>({});

  const hasUrgentTables = tables.some(
    (tItem) => tItem.state === "Needs help" || tItem.state === "Cleaning",
  );

  useEffect(() => {
    setStateStartedAt((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const tItem of tables) {
        const key = tItem.apiId || String(tItem.id);
        if (tItem.state === "Needs help" || tItem.state === "Cleaning") {
          if (!next[key]) {
            next[key] = tItem.callAt ? new Date(tItem.callAt).getTime() : Date.now();
            changed = true;
          }
        } else if (next[key]) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [tables]);

  useEffect(() => {
    if (!hasUrgentTables) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasUrgentTables]);

  const formatSlaTimer = (tItem: FloorTable) => {
    const key = tItem.apiId || String(tItem.id);
    const startMs = tItem.callAt ? new Date(tItem.callAt).getTime() : stateStartedAt[key] || nowMs;
    const elapsedSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    const mins = Math.floor(elapsedSec / 60);
    const secs = elapsedSec % 60;
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  };

  useEffect(() => {
    if (!focusTableId) return;
    const target = tables.find((tItem) => tItem.apiId === focusTableId);
    if (target) {
      if (target.floor) setActiveFloor(target.floor);
      setSelectedId(focusTableId);
    }
  }, [focusTableId, tables]);

  useEffect(() => {
    if (!selected) return;
    setDraft({
      label: selected.label,
      seats: String(selected.seats),
      floor: selected.floor,
      state: selected.state,
    });
  }, [
    selectedId,
    selected?.label,
    selected?.seats,
    selected?.floor,
    selected?.state,
  ]);

  const saveTable = async () => {
    if (!selected?.apiId) return;
    setSaving(true);
    setError("");
    try {
      const result = await apiFetch<{ table: Record<string, unknown> }>(
        `/tables/${selected.apiId}`,
        {
          method: "PATCH",
          token: token(),
          body: {
            label: draft.label.trim(),
            seats: Number(draft.seats),
            floor: draft.floor.trim(),
            status: toApiStatus(draft.state),
          },
        },
      );
      const updated = mapTable(result.table);
      onTablesChange((current) =>
        current.map((table) =>
          table.apiId === updated.apiId ? updated : table,
        ),
      );
      setSelectedId(updated.apiId || null);
      notify(`${updated.label} floor details saved`);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Table details could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const addTable = async () => {
    setSaving(true);
    setError("");
    try {
      const result = await apiFetch<{ table: Record<string, unknown> }>(
        "/tables",
        {
          method: "POST",
          token: token(),
          body: {
            label: draft.label.trim(),
            seats: Number(draft.seats),
            floor: draft.floor.trim(),
          },
        },
      );
      const created = mapTable(result.table);
      onTablesChange((current) => [...current, created]);
      setActiveFloor(created.floor);
      setSelectedId(created.apiId || null);
      setAddOpen(false);
      setDraft(emptyDraft);
      notify(`${created.label} added to the floor`);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Table could not be created.",
      );
    } finally {
      setSaving(false);
    }
  };

  const moveTable = async (
    event: React.DragEvent<HTMLButtonElement>,
    table: FloorTable,
  ) => {
    if (!canEdit || !table.apiId) return;
    const canvas = event.currentTarget.parentElement;
    const bounds = canvas?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) return;
    const positionX = Math.max(
      4,
      Math.min(
        92,
        Math.round(((event.clientX - bounds.left) / bounds.width) * 100),
      ),
    );
    const positionY = Math.max(
      5,
      Math.min(
        82,
        Math.round(((event.clientY - bounds.top) / bounds.height) * 100),
      ),
    );
    try {
      const result = await apiFetch<{ table: Record<string, unknown> }>(
        `/tables/${table.apiId}`,
        { method: "PATCH", token: token(), body: { positionX, positionY } },
      );
      const updated = mapTable(result.table);
      onTablesChange((current) =>
        current.map((entry) =>
          entry.apiId === updated.apiId ? updated : entry,
        ),
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Table position could not be saved.",
      );
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">
            GUEST EXPERIENCE
          </p>
          <h1 className="m-0 font-display text-3xl font-extrabold">
            {t("floor.title")}
          </h1>
          <p className="mb-0 mt-1 text-sm text-ink/55">
            Edit this hotel’s tables, room sections and live status.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasOwnAssignments && (
            <button
              onClick={() => setShowAllTables((v) => !v)}
              className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-bold ${!showAllTables
                ? "border-moss bg-leaf text-moss"
                : "border-ink/15 bg-white hover:bg-paper"
                }`}
            >
              {showAllTables ? "Show my tables" : "My tables · Show all"}
            </button>
          )}
          {openQrs && (
            <button
              onClick={openQrs}
              className="flex items-center gap-2 rounded-lg border border-ink/15 bg-white px-4 py-2.5 text-xs font-bold hover:bg-paper"
            >
              <QrCode size={15} />
              Table QR codes
            </button>
          )}
          {canEdit && (
            <button
              onClick={() => {
                setSectionError("");
                setRenamingSection(null);
                setSectionManagerOpen(true);
              }}
              className="flex items-center gap-2 rounded-lg border border-ink/15 bg-white px-4 py-2.5 text-xs font-bold hover:bg-paper"
            >
              <FolderKanban size={15} />
              Sections
            </button>
          )}
          {canEdit && (
            <button
              onClick={() => {
                setError("");
                setDraft({ ...emptyDraft, floor });
                setAddOpen(true);
              }}
              className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white"
            >
              <Plus size={16} />
              {t("floor.add")}
            </button>
          )}
        </div>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-orange-50 p-3 text-xs text-coral"
        >
          {error}
        </p>
      )}
      {!tables.length ? (
        <section className="rounded-xl border border-ink/5 bg-white p-10 text-center shadow-panel">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-leaf text-moss">
            <Grid2X2 size={20} />
          </span>
          <h2 className="mb-1 mt-4 font-display text-xl font-extrabold">
            {t("floor.noTables")}
          </h2>
          <p className="mx-auto max-w-sm text-xs leading-5 text-ink/55">
            Create the hotel’s floors and tables to build its live service map
            and QR codes.
          </p>
          {canEdit && (
            <button
              onClick={() => setAddOpen(true)}
              className="mt-3 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white"
            >
              Add first table
            </button>
          )}
        </section>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
          <section className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-3 text-[10px] font-semibold">
                {(
                  [
                    "Seated",
                    "Available",
                    "Cleaning",
                    "Needs help",
                    "Ready",
                  ] as FloorTable["state"][]
                ).map((state) => (
                  <span key={state} className="flex items-center gap-1.5">
                    <i className={`h-2 w-2 rounded-full ${dot(state)}`} />
                    {state}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg border border-ink/10 bg-paper p-0.5 text-[11px] font-bold">
                  <button
                    onClick={() => setViewMode("2d")}
                    className={`rounded-md px-2.5 py-1.5 ${viewMode === "2d" ? "bg-ink text-white" : "text-ink/60"}`}
                  >
                    2D Map
                  </button>
                  <button
                    onClick={() => setViewMode("3d")}
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 ${viewMode === "3d" ? "bg-ink text-white" : "text-ink/60"}`}
                  >
                    <Box size={12} /> 3D Floor
                  </button>
                </div>
                <select
                  aria-label="Floor section"
                  value={floor}
                  onChange={(event) => setActiveFloor(event.target.value)}
                  className="rounded-md border border-ink/10 bg-white px-3 py-2 text-xs font-semibold"
                >
                  {floors.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </div>
            </div>
            {viewMode === "2d" ? (
              <div
                onDragOver={(event) => event.preventDefault()}
                className="floor-grid-2d relative min-h-[340px] overflow-x-auto overflow-y-hidden rounded-lg border border-dashed border-ink/15 sm:min-h-[520px]"
              >
                <span className="absolute left-3 top-3 rounded bg-paper/80 px-2 py-0.5 text-[9px] font-bold tracking-[.16em] text-ink/70">
                  {floor.toUpperCase()}
                </span>
                {floorTables.map((table, index) => (
                  <button
                    key={table.apiId || table.id}
                    draggable={canEdit}
                    onClick={() => setSelectedId(table.apiId || null)}
                    onDragEnd={(event) => void moveTable(event, table)}
                    style={{
                      left: `${table.positionX || 10 + (index % 4) * 22}%`,
                      top: `${table.positionY || 14 + Math.floor(index / 4) * 28}%`,
                    }}
                    className={`absolute flex min-h-16 min-w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-xl border-2 px-2 text-center shadow-sm ${color(table.state)} ${selectedId === table.apiId ? "ring-2 ring-moss ring-offset-2" : table.state === "Needs help" ? "ring-2 ring-coral/60 animate-pulse" : table.state === "Cleaning" ? "ring-2 ring-amber-400/60 animate-pulse" : ""}`}
                    aria-label={`${table.label}, ${table.seats} seats, ${table.state}`}
                  >
                    <b className="text-[11px]">{table.label}</b>
                    <span className="mt-0.5 flex items-center gap-1 text-[8px]">
                      <Users size={10} />
                      {table.seats}
                    </span>
                    {(table.state === "Needs help" || table.state === "Cleaning") && (
                      <span
                        className={`mt-0.5 rounded-full px-1.5 py-0.5 text-[8px] font-extrabold leading-none text-white ${table.state === "Needs help" ? "bg-coral" : "bg-amber-600"}`}
                      >
                        {formatSlaTimer(table)}
                      </span>
                    )}
                    {table.state === "Needs help" && (
                      <i className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full border-2 border-white bg-coral" />
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <div
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest("button")) return;
                  setOrbiting({ x: e.clientX, y: e.clientY, tilt, yaw });
                }}
                onPointerMove={(e) => {
                  if (!orbiting) return;
                  setYaw(orbiting.yaw + (e.clientX - orbiting.x) * 0.35);
                  setTilt(Math.max(25, Math.min(76, orbiting.tilt - (e.clientY - orbiting.y) * 0.25)));
                }}
                onPointerUp={() => setOrbiting(null)}
                onPointerLeave={() => setOrbiting(null)}
                onWheel={(e) => {
                  e.preventDefault();
                  setZoom((z) => Math.max(0.65, Math.min(1.45, Number((z - e.deltaY * 0.001).toFixed(2)))));
                }}
                className="relative grid min-h-[360px] select-none place-items-center overflow-hidden rounded-lg border border-ink/10 bg-gradient-to-b from-[#e4ece4] via-[#eef3ed] to-[#d6e1d7] sm:min-h-[540px]"
                style={{ perspective: "1000px", cursor: orbiting ? "grabbing" : "grab" }}
              >
                <div className="absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5 rounded-lg border border-ink/10 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-ink shadow-sm">
                  <span className="hidden sm:inline">Drag to orbit · Scroll to zoom</span>
                  <span className="sm:hidden">Drag 3D</span>
                  <button
                    onClick={() => setZoom((z) => Math.min(1.45, Number((z + 0.12).toFixed(2))))}
                    className="rounded bg-paper px-1.5 py-0.5 text-[10px] font-bold hover:bg-leaf"
                  >
                    +
                  </button>
                  <button
                    onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.12).toFixed(2))))}
                    className="rounded bg-paper px-1.5 py-0.5 text-[10px] font-bold hover:bg-leaf"
                  >
                    −
                  </button>
                  <button
                    onClick={() => { setTilt(58); setYaw(-32); setZoom(1); }}
                    className="flex items-center gap-1 rounded bg-paper px-1.5 py-0.5 text-[9px] font-bold hover:bg-leaf"
                  >
                    <RotateCcw size={10} /> Reset
                  </button>
                </div>

                {/* 3D Isometric Stage */}
                <div
                  style={{
                    transform: `scale(${zoom}) rotateX(${tilt}deg) rotateZ(${yaw}deg)`,
                    transformStyle: "preserve-3d",
                    transition: orbiting ? "none" : "transform 220ms ease-out",
                  }}
                  className="relative h-[240px] w-[280px] rounded-xl border-2 border-ink/20 bg-[#f6f8f4] bg-[linear-gradient(#18332f0d_1px,transparent_1px),linear-gradient(90deg,#18332f0d_1px,transparent_1px)] bg-[size:28px_28px] shadow-[0_30px_50px_rgba(24,51,47,0.25)] sm:h-[340px] sm:w-[84%] sm:max-w-[540px]"
                >
                  {/* 3D Floor Slab Thickness (Front & Right Edges) */}
                  <div
                    style={{ transform: "rotateX(-90deg)", transformOrigin: "bottom" }}
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-[#b9c6ba]"
                  />
                  <div
                    style={{ transform: "rotateY(90deg)", transformOrigin: "right" }}
                    className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-[#a7b6a8]"
                  />
                  {/* Back & Left Architectural Walls */}
                  <div
                    style={{ transform: "rotateX(-90deg)", transformOrigin: "top" }}
                    className="pointer-events-none absolute inset-x-0 top-0 h-14 border-b border-ink/10 bg-gradient-to-b from-[#e9efe8] to-[#f8faf7]"
                  />
                  <div
                    style={{ transform: "rotateY(90deg)", transformOrigin: "left" }}
                    className="pointer-events-none absolute inset-y-0 left-0 w-14 border-r border-ink/10 bg-gradient-to-r from-[#dfe7de] to-[#f5f8f4]"
                  />

                  <span className="absolute bottom-3 left-4 text-[9px] font-bold tracking-[.18em] text-ink/40">
                    {floor.toUpperCase()} · 3D
                  </span>

                  {floorTables.map((table, index) => {
                    const left = table.positionX || 16 + (index % 4) * 22;
                    const top = table.positionY || 22 + Math.floor(index / 4) * 28;
                    const chairCount = Math.min(8, Math.max(2, table.seats));
                    const isSelected = selectedId === table.apiId;
                    const sideColor =
                      table.state === "Seated"
                        ? "#285d50"
                        : table.state === "Needs help"
                          ? "#c2593f"
                          : table.state === "Ready"
                            ? "#a8c732"
                            : "#cbd5cb";
                    return (
                      <button
                        key={table.apiId || table.id}
                        onClick={() => setSelectedId(table.apiId || null)}
                        style={{
                          left: `${left}%`,
                          top: `${top}%`,
                          transform: "translate(-50%, -50%)",
                          transformStyle: "preserve-3d",
                        }}
                        className="group absolute h-14 w-14 focus:outline-none"
                        aria-label={`3D ${table.label}, ${table.seats} seats, ${table.state}`}
                      >
                        {/* Floor Shadow */}
                        <span
                          style={{ transform: "translateZ(1px)" }}
                          className={`pointer-events-none absolute -inset-1 rounded-xl blur-[4px] ${table.state === "Needs help" ? "animate-pulse bg-coral/45" : table.state === "Cleaning" ? "animate-pulse bg-amber-400/45" : "bg-ink/20"}`}
                        />

                        {/* 3D Chairs with Seat + Upright Backrest */}
                        {Array.from({ length: chairCount }).map((_, cIdx) => {
                          const angle = (cIdx / chairCount) * Math.PI * 2;
                          const cx = Math.cos(angle) * 38;
                          const cy = Math.sin(angle) * 38;
                          const deg = (angle * 180) / Math.PI + 90;
                          return (
                            <span
                              key={cIdx}
                              style={{
                                transform: `translate(${cx}px, ${cy}px) rotateZ(${deg}deg) translateZ(10px)`,
                                transformStyle: "preserve-3d",
                              }}
                              className="pointer-events-none absolute left-1/2 top-1/2 -ml-2 -mt-2 h-4 w-4 rounded-sm border border-ink/25 bg-[#f2f5f0] shadow-sm"
                            >
                              {/* Upright chair backrest */}
                              <span
                                style={{ transform: "rotateX(-90deg)", transformOrigin: "top" }}
                                className="absolute inset-x-0 top-0 h-3 rounded-t-sm bg-[#2a4540]"
                              />
                            </span>
                          );
                        })}

                        {/* Table Center Pedestal Leg */}
                        <span
                          style={{
                            transform: "translateZ(10px) rotateX(-90deg)",
                            transformOrigin: "center",
                          }}
                          className="pointer-events-none absolute left-1/2 top-1/2 -ml-1.5 -mt-3 h-6 w-3 bg-ink/65"
                        />

                        {/* 3D Extruded Tabletop Sides (Front, Back, Left, Right) */}
                        <span
                          style={{ transform: "translateZ(26px)", transformStyle: "preserve-3d" }}
                          className={`relative flex h-14 w-14 flex-col items-center justify-center rounded-md border-2 shadow-md transition-transform group-hover:translate-y-[-2px] ${color(table.state)} ${isSelected ? "ring-2 ring-moss ring-offset-2" : ""}`}
                        >
                          {/* 4 Extruded Edges (6px thick tabletop) */}
                          <span
                            style={{ transform: "rotateX(-90deg)", transformOrigin: "bottom", background: sideColor }}
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5"
                          />
                          <span
                            style={{ transform: "rotateX(90deg)", transformOrigin: "top", background: sideColor }}
                            className="pointer-events-none absolute inset-x-0 top-0 h-2.5 brightness-90"
                          />
                          <span
                            style={{ transform: "rotateY(90deg)", transformOrigin: "right", background: sideColor }}
                            className="pointer-events-none absolute inset-y-0 right-0 w-2.5 brightness-75"
                          />
                          <span
                            style={{ transform: "rotateY(-90deg)", transformOrigin: "left", background: sideColor }}
                            className="pointer-events-none absolute inset-y-0 left-0 w-2.5 brightness-95"
                          />

                          <b className="text-[10px] leading-tight">{table.label}</b>
                          <span className="mt-0.5 flex items-center gap-0.5 text-[8px]">
                            <Users size={9} />
                            {table.seats}
                          </span>
                          {table.state === "Needs help" && (
                            <i className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-coral" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
          <aside className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
            {selected ? (
              <>
                <div className="flex items-start justify-between">
                  <div>
                    <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">
                      TABLE SETTINGS
                    </p>
                    <h2 className="m-0 text-base font-bold">
                      {selected.label}
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedId(null)}
                    aria-label="Close"
                  >
                    <X size={17} />
                  </button>
                </div>
                {canEdit ? (
                  <div className="mt-5 space-y-3">
                    <Field
                      label="Table label"
                      value={draft.label}
                      onChange={(value) => setDraft({ ...draft, label: value })}
                    />
                    <Field
                      label={t("floor.seats")}
                      type="number"
                      value={draft.seats}
                      onChange={(value) => setDraft({ ...draft, seats: value })}
                    />
                    <FloorSectionField
                      label={t("floor.section")}
                      value={draft.floor}
                      floors={floors}
                      onChange={(value) => setDraft({ ...draft, floor: value })}
                      onCreate={async (name) => {
                        const created = await createFloorSection(name);
                        if (created) setDraft((d) => ({ ...d, floor: created }));
                        return created;
                      }}
                    />
                    <label className="block text-[10px] font-bold">
                      {t("floor.status")}
                      <select
                        value={draft.state}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            state: event.target.value as FloorTable["state"],
                          })
                        }
                        className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs"
                      >
                        <option>Available</option>
                        <option>Seated</option>
                        <option>Cleaning</option>
                        <option>Needs help</option>
                        <option>Ready</option>
                      </select>
                    </label>
                    {selected.state === "Cleaning" && selected.apiId && (
                      <button
                        type="button"
                        onClick={async () => {
                          const tableId = selected.apiId;
                          const tableLabel = selected.label;
                          const prevCallAt = selected.callAt;
                          try {
                            await apiFetch(`/tables/${tableId}`, {
                              method: "PATCH",
                              token: token(),
                              body: { status: "available" },
                            });
                            onTablesChange((cur) =>
                              cur.map((tItem) =>
                                tItem.apiId === tableId ? { ...tItem, state: "Available" } : tItem,
                              ),
                            );
                            setDraft((d) => ({ ...d, state: "Available" }));
                            notify(`${tableLabel} marked cleared & available`, async () => {
                              try {
                                await apiFetch(`/tables/${tableId}`, {
                                  method: "PATCH",
                                  token: token(),
                                  body: { status: "cleaning" },
                                });
                                onTablesChange((cur) =>
                                  cur.map((tItem) =>
                                    tItem.apiId === tableId
                                      ? { ...tItem, state: "Cleaning", callAt: prevCallAt }
                                      : tItem,
                                  ),
                                );
                              } catch {
                                // ignore
                              }
                            });
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Could not mark cleared.");
                          }
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 py-2.5 text-xs font-bold text-white hover:bg-amber-700"
                      >
                        <Check size={14} /> Table Cleared → Available
                      </button>
                    )}
                    <button
                      disabled={saving}
                      onClick={() => void saveTable()}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink py-3 text-xs font-bold text-white disabled:opacity-50"
                    >
                      <Check size={15} />
                      {saving ? "Saving…" : t("floor.save")}
                    </button>
                    {selected.apiId && (
                      <div className="mt-3 space-y-2 rounded-xl border border-ink/10 bg-paper/60 p-3">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-moss">
                            <KeyRound size={12} /> Table Security PIN
                          </span>
                          {selected.tablePin ? (
                            <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-xs font-extrabold tracking-widest text-white">
                              {selected.tablePin}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-ink/45">Inactive</span>
                          )}
                        </div>
                        <p className="m-0 text-[10px] leading-4 text-ink/60">
                          When active, guests must enter this 4-digit PIN before ordering so outsiders cannot place fake orders.
                        </p>
                        <div className="flex gap-1.5">
                          {selected.tablePin && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(selected.tablePin || "");
                                notify(`Copied PIN ${selected.tablePin} for ${selected.label}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-ink/15 bg-white px-2.5 py-1.5 text-[10px] font-bold hover:bg-paper"
                            >
                              <Copy size={11} /> Copy
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await apiFetch<{ tablePin: string }>(`/tables/${selected.apiId}/pin`, {
                                  method: "POST",
                                  token: token(),
                                  body: {},
                                });
                                onTablesChange((cur) =>
                                  cur.map((t) => (t.id === selected.id ? { ...t, tablePin: res.tablePin } : t)),
                                );
                                notify(`${selected.label} PIN set to ${res.tablePin}`);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "Could not generate PIN.");
                              }
                            }}
                            className="flex-1 rounded-md bg-ink px-2.5 py-1.5 text-[10px] font-bold text-white"
                          >
                            {selected.tablePin ? "Rotate PIN" : "Activate PIN"}
                          </button>
                          {selected.tablePin && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/tables/${selected.apiId}/pin`, {
                                    method: "POST",
                                    token: token(),
                                    body: { clear: true },
                                  });
                                  onTablesChange((cur) =>
                                    cur.map((t) => (t.id === selected.id ? { ...t, tablePin: "" } : t)),
                                  );
                                  notify(`Cleared PIN for ${selected.label}`);
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : "Could not clear PIN.");
                                }
                              }}
                              className="rounded-md border border-ink/15 bg-white px-2.5 py-1.5 text-[10px] font-bold text-coral hover:bg-orange-50"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {selected.apiId && staffList.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-ink/10 pt-3">
                        <p className="m-0 text-[10px] font-bold">Assigned staff for {selected.label}</p>
                        <div className="max-h-32 space-y-1 overflow-y-auto">
                          {staffList.map((member) => {
                            const viaFloor = (member.assignedFloors || []).some(
                              (f) => f.toLowerCase() === selected.floor.toLowerCase(),
                            );
                            const direct = (member.assignedTableIds || []).includes(selected.apiId!);
                            return (
                              <label key={member.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-ink/10 px-2.5 py-1.5 text-[11px]">
                                <span className="flex items-center gap-2 truncate">
                                  <input
                                    type="checkbox"
                                    disabled={savingAssignees}
                                    checked={direct}
                                    onChange={async () => {
                                      const currentDirectIds = staffList
                                        .filter((m) => (m.assignedTableIds || []).includes(selected.apiId!))
                                        .map((m) => m.id);
                                      const nextIds = direct
                                        ? currentDirectIds.filter((id) => id !== member.id)
                                        : [...currentDirectIds, member.id];
                                      setSavingAssignees(true);
                                      try {
                                        await apiFetch(`/tables/${selected.apiId}/assignees`, {
                                          method: "PATCH",
                                          token: token(),
                                          body: { staffIds: nextIds },
                                        });
                                        setStaffList((cur) =>
                                          cur.map((m) =>
                                            m.id === member.id
                                              ? {
                                                ...m,
                                                assignedTableIds: direct
                                                  ? (m.assignedTableIds || []).filter((tid) => tid !== selected.apiId)
                                                  : [...(m.assignedTableIds || []), selected.apiId!],
                                              }
                                              : m,
                                          ),
                                        );
                                        notify(`Updated assignees for ${selected.label}`);
                                      } catch (err) {
                                        setError(err instanceof Error ? err.message : "Could not update assignees.");
                                      } finally {
                                        setSavingAssignees(false);
                                      }
                                    }}
                                  />
                                  <span className="truncate font-semibold">{member.name}</span>
                                </span>
                                <span className="shrink-0 text-[9px] text-ink/50">
                                  {viaFloor ? "via floor" : member.role}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <p className="m-0 text-[9px] text-ink/45">
                      Drag the table on the map to save its position.
                    </p>
                    {tables.length > 1 && selected.apiId && (
                      <div className="mt-3 space-y-2 border-t border-ink/10 pt-3">
                        <label className="block text-[10px] font-bold">
                          Transfer or merge into table
                          <select
                            value={targetTableId}
                            onChange={(e) => setTargetTableId(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-ink/15 bg-white p-2 text-xs"
                          >
                            <option value="">Select destination table…</option>
                            {tables
                              .filter((tItem) => tItem.apiId && tItem.apiId !== selected.apiId)
                              .map((tItem) => (
                                <option key={tItem.apiId} value={tItem.apiId}>
                                  {tItem.label} ({tItem.floor})
                                </option>
                              ))}
                          </select>
                        </label>
                        <div className="flex gap-2">
                          <button
                            disabled={!targetTableId}
                            onClick={async () => {
                              try {
                                const res = await apiFetch<{ movedOrders: number; source: Record<string, unknown>; target: Record<string, unknown> }>(
                                  `/tables/${selected.apiId}/transfer`,
                                  { method: "POST", token: token(), body: { targetTableId } },
                                );
                                onTablesChange((cur) =>
                                  cur.map((tItem) =>
                                    tItem.apiId === selected.apiId
                                      ? mapTable(res.source)
                                      : tItem.apiId === targetTableId
                                        ? mapTable(res.target)
                                        : tItem,
                                  ),
                                );
                                notify(`Transferred ${res.movedOrders} order(s)`);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "Transfer failed.");
                              }
                            }}
                            className="flex-1 rounded-lg border border-ink/15 py-2 text-[10px] font-bold disabled:opacity-40"
                          >
                            Transfer
                          </button>
                          <button
                            disabled={!targetTableId}
                            onClick={async () => {
                              try {
                                const res = await apiFetch<{ combinedOrders: number; source: Record<string, unknown>; target: Record<string, unknown> }>(
                                  `/tables/${selected.apiId}/merge`,
                                  { method: "POST", token: token(), body: { targetTableId } },
                                );
                                onTablesChange((cur) =>
                                  cur.map((tItem) =>
                                    tItem.apiId === selected.apiId
                                      ? mapTable(res.source)
                                      : tItem.apiId === targetTableId
                                        ? mapTable(res.target)
                                        : tItem,
                                  ),
                                );
                                notify(`Merged tables (${res.combinedOrders} order(s))`);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "Merge failed.");
                              }
                            }}
                            className="flex-1 rounded-lg bg-moss py-2 text-[10px] font-bold text-white disabled:opacity-40"
                          >
                            Merge bill
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-5 space-y-3 text-xs">
                    <p className="flex justify-between">
                      <span className="text-ink/50">{t("floor.seats")}</span>
                      <b>{selected.seats}</b>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-ink/50">{t("floor.section")}</span>
                      <b>{selected.floor}</b>
                    </p>
                    <p className="flex justify-between">
                      <span className="text-ink/50">{t("floor.status")}</span>
                      <b>{selected.state}</b>
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="flex min-h-48 flex-col justify-center">
                <span className="grid h-10 w-10 place-items-center rounded-lg bg-leaf text-moss">
                  <Grid2X2 size={18} />
                </span>
                <h2 className="mb-1 mt-3 text-sm font-bold">Select a table</h2>
                <p className="m-0 text-xs leading-5 text-ink/55">
                  View guest status or update its layout and floor assignment.
                </p>
              </div>
            )}
          </aside>
        </div>
      )}
      {addOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl">
            <header className="mb-4 flex items-start justify-between">
              <div>
                <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">
                  FLOOR SETUP
                </p>
                <h2 className="m-0 font-display text-xl font-extrabold">
                  Add hotel table
                </h2>
              </div>
              <button onClick={() => setAddOpen(false)} aria-label="Close">
                <X size={18} />
              </button>
            </header>
            <div className="space-y-3">
              <Field
                label="Table label"
                value={draft.label}
                onChange={(value) => setDraft({ ...draft, label: value })}
              />
              <Field
                label="Seats"
                type="number"
                value={draft.seats}
                onChange={(value) => setDraft({ ...draft, seats: value })}
              />
              <FloorSectionField
                label="Floor / section"
                value={draft.floor}
                floors={floors}
                onChange={(value) => setDraft({ ...draft, floor: value })}
                onCreate={async (name) => {
                  const created = await createFloorSection(name);
                  if (created) setDraft((d) => ({ ...d, floor: created }));
                  return created;
                }}
              />
            </div>
            <button
              disabled={saving}
              onClick={() => void addTable()}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-ink py-3 text-xs font-bold text-white disabled:opacity-50"
            >
              <Plus size={15} />
              {saving ? "Creating…" : "Create table & QR"}
            </button>
          </section>
        </div>
      )}
      {sectionManagerOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <header className="mb-4 flex items-start justify-between">
              <div>
                <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">
                  FLOOR SETUP
                </p>
                <h2 className="m-0 font-display text-xl font-extrabold">
                  Manage floor / sections
                </h2>
              </div>
              <button onClick={() => setSectionManagerOpen(false)} aria-label="Close">
                <X size={18} />
              </button>
            </header>
            <div className="flex gap-2">
              <input
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    void createFloorSection(newSectionName).then((created) => {
                      if (created) setNewSectionName("");
                    });
                  }
                }}
                placeholder="New section (e.g. Rooftop, Patio)"
                className="flex-1 rounded-lg border border-ink/15 px-3 py-2 text-xs"
              />
              <button
                onClick={() => {
                  void createFloorSection(newSectionName).then((created) => {
                    if (created) setNewSectionName("");
                  });
                }}
                className="rounded-lg bg-ink px-3.5 py-2 text-xs font-bold text-white"
              >
                Add
              </button>
            </div>
            {sectionError && (
              <p role="alert" className="mt-2 rounded-lg bg-orange-50 p-2.5 text-xs text-coral">
                {sectionError}
              </p>
            )}
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
              {floors.map((fl) => (
                <div
                  key={fl}
                  className="flex items-center justify-between gap-2 rounded-lg border border-ink/10 px-3 py-2"
                >
                  {renamingSection?.oldName === fl ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        value={renamingSection.newName}
                        onChange={(e) =>
                          setRenamingSection({ ...renamingSection, newName: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void saveRenameSection();
                        }}
                        className="flex-1 rounded-md border border-ink/20 px-2 py-1 text-xs"
                        autoFocus
                      />
                      <button
                        onClick={() => void saveRenameSection()}
                        className="rounded-md bg-moss px-2.5 py-1 text-[10px] font-bold text-white"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setRenamingSection(null)}
                        className="rounded-md border border-ink/15 px-2 py-1 text-[10px] font-bold"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="text-xs font-semibold">{fl}</span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setRenamingSection({ oldName: fl, newName: fl })}
                          aria-label={`Rename ${fl}`}
                          className="rounded-md p-1.5 text-ink/55 hover:bg-paper hover:text-ink"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => void deleteFloorSection(fl)}
                          disabled={floors.length <= 1}
                          aria-label={`Delete ${fl}`}
                          className="rounded-md p-1.5 text-ink/55 hover:bg-orange-50 hover:text-coral disabled:opacity-30"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
            <p className="mb-0 mt-3 text-[10px] text-ink/50">
              Renaming or deleting a section automatically updates tables in that section.
            </p>
          </section>
        </div>
      )}
      <WaitlistPanel notify={notify} />
    </div>
  );
}

function FloorSectionField({
  label,
  value,
  floors,
  onChange,
  onCreate,
}: {
  label: string;
  value: string;
  floors: string[];
  onChange: (value: string) => void;
  onCreate: (name: string) => Promise<string | null>;
}) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const options = floors.includes(value) ? floors : [value, ...floors].filter(Boolean);
  return (
    <div className="block text-[10px] font-bold">
      <div className="flex items-center justify-between">
        <span>{label}</span>
        <button
          type="button"
          onClick={() => {
            setCreating((c) => !c);
            setNewName("");
          }}
          className="text-[10px] font-bold text-moss hover:underline"
        >
          {creating ? "Cancel" : "+ New section"}
        </button>
      </div>
      {creating ? (
        <div className="mt-1.5 flex gap-1.5">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void onCreate(newName).then((created) => {
                  if (created) {
                    setCreating(false);
                    setNewName("");
                  }
                });
              }
            }}
            placeholder="e.g. Rooftop, Patio"
            className="flex-1 rounded-lg border border-ink/15 p-2.5 text-xs font-normal"
            autoFocus
          />
          <button
            type="button"
            onClick={() => {
              void onCreate(newName).then((created) => {
                if (created) {
                  setCreating(false);
                  setNewName("");
                }
              });
            }}
            className="rounded-lg bg-ink px-3 text-[10px] font-bold text-white"
          >
            Create
          </button>
        </div>
      ) : (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs font-normal"
        >
          {options.map((fl) => (
            <option key={fl} value={fl}>
              {fl}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <label className="block text-[10px] font-bold">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
      />
    </label>
  );
}

function roleCanEdit() {
  const role = localStorage.getItem("dinecore-role") || "";
  return ["hotel-superadmin", "hotel-admin", "admin", "manager"].includes(role);
}

function mapTable(table: Record<string, unknown>): FloorTable {
  const statusMap: Record<string, FloorTable["state"]> = {
    available: "Available",
    seated: "Seated",
    "needs-help": "Needs help",
    ready: "Ready",
    cleaning: "Cleaning",
  };
  return {
    id: Number(String(table.label).match(/\d+/)?.[0] || 0),
    apiId: String(table._id || ""),
    label: String(table.label || "Table"),
    seats: Number(table.seats || 2),
    floor: String(table.floor || "Main dining room"),
    state: statusMap[String(table.status)] || "Available",
    positionX: Number(table.positionX || 0),
    positionY: Number(table.positionY || 0),
    callAt: table.callAt ? String(table.callAt) : undefined,
  };
}

function toApiStatus(state: FloorTable["state"]) {
  return state === "Needs help" ? "needs-help" : state.toLowerCase();
}
function dot(state: FloorTable["state"]) {
  return state === "Seated"
    ? "bg-moss"
    : state === "Cleaning"
      ? "bg-amber-500"
      : state === "Needs help"
        ? "bg-coral"
        : state === "Ready"
          ? "bg-citrus"
          : "bg-ink/20";
}
function color(state: FloorTable["state"]) {
  return state === "Seated"
    ? "border-moss/20 bg-leaf/80 text-moss"
    : state === "Cleaning"
      ? "border-amber-300 bg-amber-50 text-amber-800"
      : state === "Needs help"
        ? "border-coral/30 bg-orange-50 text-coral"
        : state === "Ready"
          ? "border-citrus bg-lime-50 text-ink"
          : "border-ink/10 bg-white text-ink/55";
}
