"use client";

import { useMemo, useRef, useState } from "react";
import type { DiningFloorFeature, DiningFloorPlan, DiningTable } from "@/lib/api-client";

type Position = { x: number; y: number };
type DragState = {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
};

type Props = {
  plan: DiningFloorPlan;
  tables: DiningTable[];
  selectedTableId?: string;
  tableLabels?: Record<string, string>;
  onSelectTable?: (tableId: string) => void;
  editable?: boolean;
  onMoveTable?: (table: DiningTable, position: Position) => Promise<void>;
  onMoveFeatures?: (features: DiningFloorFeature[]) => Promise<void>;
  onMoveWalkway?: (endpoint: "start" | "end", position: Position) => Promise<void>;
};

const FEATURE_PRESENTATION: Record<DiningFloorFeature["type"], { icon: string; tone: string }> = {
  ENTRANCE: { icon: "↗", tone: "border-emerald-300 bg-emerald-50 text-emerald-900" },
  FRONT_DESK: { icon: "▣", tone: "border-blue-300 bg-blue-50 text-blue-900" },
  RESTROOM: { icon: "WC", tone: "border-violet-300 bg-violet-50 text-violet-900" },
  KITCHEN: { icon: "♨", tone: "border-orange-300 bg-orange-50 text-orange-900" },
  WINDOW: { icon: "▤", tone: "border-sky-300 bg-sky-50 text-sky-900" },
  WAYPOINT: { icon: "➜", tone: "border-amber-300 bg-amber-50 text-amber-900" },
  EXIT: { icon: "⇱", tone: "border-rose-300 bg-rose-50 text-rose-900" },
  STAIRS: { icon: "▥", tone: "border-stone-300 bg-stone-50 text-stone-900" },
  ELEVATOR: { icon: "⇅", tone: "border-stone-300 bg-stone-50 text-stone-900" },
  BAR: { icon: "▰", tone: "border-fuchsia-300 bg-fuchsia-50 text-fuchsia-900" },
};

const SETTING_BACKGROUND: Record<DiningFloorPlan["setting"], string> = {
  INDOOR: "bg-[#f5f4ed]",
  ROOFTOP: "bg-gradient-to-b from-sky-100 via-sky-50 to-[#f6f1df]",
  TERRACE: "bg-gradient-to-b from-sky-50 to-emerald-50",
  GARDEN: "bg-gradient-to-br from-emerald-50 via-lime-50 to-amber-50",
  OUTDOOR: "bg-gradient-to-b from-sky-100 to-emerald-50",
  BASEMENT: "bg-gradient-to-b from-stone-100 to-stone-200",
};

function coordinates(event: React.PointerEvent<HTMLDivElement>): Position {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.max(4, Math.min(96, ((event.clientX - bounds.left) / bounds.width) * 100)),
    y: Math.max(6, Math.min(94, ((event.clientY - bounds.top) / bounds.height) * 100)),
  };
}

export function RestaurantFloorPlan({
  plan,
  tables,
  selectedTableId,
  tableLabels,
  onSelectTable,
  editable = false,
  onMoveTable,
  onMoveFeatures,
  onMoveWalkway,
}: Props) {
  const drag = useRef<DragState | null>(null);
  const [previewPositions, setPreviewPositions] = useState<Record<string, Position>>({});
  const [draggingKey, setDraggingKey] = useState("");
  const [showMovement, setShowMovement] = useState(true);
  const [showSeats, setShowSeats] = useState(true);

  const activeFeatures = useMemo(() => plan.features ?? [], [plan.features]);
  const route = useMemo(() => {
    const waypoints = activeFeatures
      .filter((feature) => feature.type === "WAYPOINT");
    return [
      { x: Number(plan.walkway_start_x), y: Number(plan.walkway_start_y) },
      ...waypoints,
      { x: Number(plan.walkway_end_x), y: Number(plan.walkway_end_y) },
    ];
  }, [activeFeatures, plan.walkway_end_x, plan.walkway_end_y, plan.walkway_start_x, plan.walkway_start_y]);
  const routePath = route.map((point, index) =>
    `${index === 0 ? "M" : "L"} ${point.x * 10} ${point.y * 5}`,
  ).join(" ");

  function startDrag(event: React.PointerEvent<HTMLButtonElement>, key: string) {
    if (!editable) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    setDraggingKey(key);
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!active.moved && Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < 4) return;
    active.moved = true;
    const position = coordinates(event);
    setPreviewPositions((current) => ({ ...current, [active.key]: position }));
  }

  async function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = null;
    setDraggingKey("");
    const [kind, id] = active.key.split(":", 2);
    if (!active.moved) {
      if (kind === "table") onSelectTable?.(id);
      return;
    }

    const position = coordinates(event);
    try {
      if (kind === "table") {
        const table = tables.find((item) => item.id === id);
        if (table && onMoveTable) await onMoveTable(table, position);
      } else if (kind === "walkway" && onMoveWalkway) {
        await onMoveWalkway(id as "start" | "end", position);
      } else if (onMoveFeatures) {
        await onMoveFeatures(activeFeatures.map((feature) =>
          feature.id === id ? { ...feature, ...position } : feature,
        ));
      }
    } finally {
      setPreviewPositions((current) => {
        const next = { ...current };
        delete next[active.key];
        return next;
      });
    }
  }

  function cancelDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    const key = drag.current.key;
    drag.current = null;
    setDraggingKey("");
    setPreviewPositions((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  return (
    <div
      className={`relative w-full touch-none overflow-hidden rounded-xl border border-line ${SETTING_BACKGROUND[plan.setting]}`}
      style={{
        aspectRatio: `${Number(plan.width_m) || 12} / ${Number(plan.length_m) || 8}`,
        minHeight: 300,
        maxHeight: 520,
      }}
      onPointerMove={moveDrag}
      onPointerUp={(event) => void endDrag(event)}
      onPointerCancel={cancelDrag}
    >
      <div className="absolute inset-2 rounded-lg border border-black/10" />

      <div className="absolute left-3 top-3 z-40 flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={showMovement} onClick={() => setShowMovement((value) => !value)} className={`rounded-full border px-2.5 py-1.5 text-[9px] font-semibold shadow-sm backdrop-blur transition ${showMovement ? "border-forest/20 bg-white/90 text-forest" : "border-black/10 bg-white/70 text-slate-600"}`}>
          <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${showMovement ? "animate-pulse bg-emerald-500" : "bg-slate-400"}`} />{showMovement ? "Live movement" : "Show movement"}
        </button>
        <button type="button" aria-pressed={showSeats} onClick={() => setShowSeats((value) => !value)} className={`rounded-full border px-2.5 py-1.5 text-[9px] font-semibold shadow-sm backdrop-blur transition ${showSeats ? "border-amber-300 bg-white/90 text-amber-900" : "border-black/10 bg-white/70 text-slate-600"}`}>
          {showSeats ? "Hide seats" : "Show seats"}
        </button>
      </div>

      <div className="pointer-events-none absolute right-3 top-3 z-30 hidden rounded-lg border border-white/80 bg-white/80 px-2.5 py-2 text-[9px] text-slate-600 shadow-sm backdrop-blur sm:block">
        <span className="font-semibold text-forest">Entry to exit · full walking route</span><br />People move in both directions
      </div>

      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
        <path id="restaurant-walkway-route" d={routePath} fill="none" stroke="#f8fafc" strokeWidth="34" strokeLinecap="round" strokeLinejoin="round" />
        <path d={routePath} fill="none" stroke="#cde7d8" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" opacity=".9" />
        <path className="restaurant-walkway-line" d={routePath} fill="none" stroke="#527a65" strokeWidth="2.5" strokeDasharray="8 8" strokeLinecap="round" />
        {showMovement && <><g className="restaurant-walkway-visitor" transform="translate(-8,-10)">
          <animateMotion dur="14s" repeatCount="indefinite"><mpath href="#restaurant-walkway-route" /></animateMotion>
          <circle cx="8" cy="3" r="3" fill="#334155" />
          <path d="M8 6v7m0-4-4 3m4-3 4 3m-4 1-3 5m3-5 4 5" fill="none" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
        </g>
        <g className="restaurant-walkway-visitor" transform="translate(-8,-10)">
          <animateMotion dur="18s" begin="-7s" repeatCount="indefinite" keyPoints="1;0" keyTimes="0;1" calcMode="linear"><mpath href="#restaurant-walkway-route" /></animateMotion>
          <circle cx="8" cy="3" r="3" fill="#9a3412" />
          <path d="M8 6v7m0-4-4 3m4-3 4 3m-4 1-3 5m3-5 4 5" fill="none" stroke="#9a3412" strokeWidth="2" strokeLinecap="round" />
          <path d="M11 7h7v1h-7" fill="#d97706" />
        </g></>}
      </svg>

      {activeFeatures.filter((feature) => {
        if (feature.type === "ENTRANCE") {
          return Math.hypot(feature.x - Number(plan.walkway_start_x), feature.y - Number(plan.walkway_start_y)) > 3;
        }
        if (feature.type === "EXIT") {
          return Math.hypot(feature.x - Number(plan.walkway_end_x), feature.y - Number(plan.walkway_end_y)) > 3;
        }
        return true;
      }).map((feature) => {
        const position = previewPositions[`feature:${feature.id}`] ?? { x: feature.x, y: feature.y };
        const presentation = FEATURE_PRESENTATION[feature.type];
        return (
          <button
            key={feature.id}
            type="button"
            disabled={!editable}
            aria-label={`${feature.label}${editable ? ", drag to reposition" : ""}`}
            onPointerDown={(event) => startDrag(event, `feature:${feature.id}`)}
            style={{ left: `${position.x}%`, top: `${position.y}%` }}
            className={`absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1.5 text-[9px] font-semibold shadow-sm ${presentation.tone} ${editable ? "cursor-grab active:cursor-grabbing" : "cursor-default"} ${draggingKey === `feature:${feature.id}` ? "scale-105 ring-2 ring-forest/30" : ""}`}
          >
            <span className="grid h-5 min-w-5 place-items-center rounded bg-white/70 px-0.5 text-[10px]">{presentation.icon}</span>
            <span>{feature.label}</span>
          </button>
        );
      })}

      {(["start", "end"] as const).map((endpoint) => {
        const key = `walkway:${endpoint}`;
        const storedPosition = endpoint === "start"
          ? { x: Number(plan.walkway_start_x), y: Number(plan.walkway_start_y) }
          : { x: Number(plan.walkway_end_x), y: Number(plan.walkway_end_y) };
        const position = previewPositions[key] ?? storedPosition;
        return (
          <button
            key={endpoint}
            type="button"
            disabled={!editable}
            aria-label={`${endpoint === "start" ? "Entrance" : "Exit"} point${editable ? ", drag to reposition" : ""}`}
            onPointerDown={(event) => startDrag(event, key)}
            style={{ left: `${position.x}%`, top: `${position.y}%` }}
            className={`absolute z-30 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-[10px] font-bold text-white shadow-md ${endpoint === "start" ? "bg-emerald-700" : "bg-indigo-700"} ${editable ? "cursor-grab active:cursor-grabbing" : "cursor-default"}`}
          >
            {endpoint === "start" ? "IN" : "OUT"}
          </button>
        );
      })}

      {activeFeatures.filter((feature) => ["FRONT_DESK", "KITCHEN", "BAR"].includes(feature.type)).map((feature) => {
        const position = previewPositions[`feature:${feature.id}`] ?? { x: feature.x, y: feature.y };
        return (
          <span
            key={`staff-${feature.id}`}
            aria-hidden="true"
            title={feature.type === "FRONT_DESK" ? "Host" : "Restaurant staff"}
            style={{ left: `calc(${position.x}% + 24px)`, top: `calc(${position.y}% - 20px)` }}
            className="restaurant-station-person pointer-events-none absolute z-30 text-base"
          >
            {feature.type === "FRONT_DESK" ? "🧑‍💼" : "🧑‍🍳"}
          </span>
        );
      })}

      {tables.map((table) => {
        const key = `table:${table.id}`;
        const position = previewPositions[key] ?? { x: Number(table.layout_x), y: Number(table.layout_y) };
        const selected = table.id === selectedTableId;
        const unavailable = table.available === false;
        const tableLabel = tableLabels?.[table.id];
        const seatCount = Math.max(1, Math.min(24, Number(table.capacity) || 1));
        return (
          <div
            key={table.id}
            className={`absolute z-20 h-[92px] w-[100px] -translate-x-1/2 -translate-y-1/2 ${draggingKey === key ? "scale-105" : ""}`}
            style={{ left: `${position.x}%`, top: `${position.y}%` }}
          >
            {showSeats && Array.from({ length: seatCount }, (_, index) => {
              const angle = (index / seatCount) * Math.PI * 2 - Math.PI / 2;
              return (
                <span
                  key={index}
                  aria-hidden="true"
                  className={`absolute left-1/2 top-1/2 h-3 w-3 rounded-[4px] border shadow-sm transition-colors ${unavailable ? "border-gray-400 bg-gray-300" : selected ? "border-amber-700 bg-amber-400" : "border-amber-800/50 bg-amber-200"}`}
                  style={{
                    transform: `translate(calc(-50% + ${Math.cos(angle) * 39}px), calc(-50% + ${Math.sin(angle) * 39}px)) rotate(${(angle * 180) / Math.PI + 90}deg)`,
                  }}
                />
              );
            })}
            <button
              type="button"
              disabled={!editable && unavailable && !onSelectTable}
              aria-pressed={selected}
              aria-label={`Table ${table.table_number}, ${table.capacity} seats${tableLabel ? `, ${tableLabel}` : ""}${unavailable ? ", unavailable" : ""}${editable ? ", drag to reposition" : ""}`}
              onPointerDown={(event) => startDrag(event, key)}
              onClick={() => onSelectTable?.(table.id)}
              className={`absolute left-1/2 top-1/2 flex ${tableLabel ? "h-[68px] w-[100px]" : "h-[50px] w-[58px]"} -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center border px-1 text-[9px] font-bold shadow-md transition ${table.shape === "ROUND" ? "rounded-full" : "rounded-xl"} ${selected ? "z-10 border-amber-500 bg-amber-100 text-amber-950 ring-2 ring-amber-300" : unavailable ? "border-gray-300 bg-gray-200 text-gray-500" : "border-forest/40 bg-white text-forest hover:bg-mint"} ${editable ? "cursor-grab active:cursor-grabbing" : ""}`}
            >
              <span className="truncate">{table.table_number}</span>
              <span className="mt-0.5 font-normal">{table.capacity} seats</span>
              {tableLabel && <span className="mt-0.5 max-w-full truncate text-[8px] font-semibold">{tableLabel}</span>}
            </button>
          </div>
        );
      })}

      <div className="absolute bottom-3 left-3 z-30 rounded-md border border-white/80 bg-white/85 px-2 py-1 text-[9px] font-semibold text-slate-600 shadow-sm">
        {plan.floor_label} · {plan.width_m} m × {plan.length_m} m · {plan.setting.toLowerCase().replaceAll("_", " ")} · {plan.view_label}
      </div>
    </div>
  );
}
