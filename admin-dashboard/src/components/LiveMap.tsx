"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";
import type { BeatPlan, Dealer, Rep, RepLocation, ScanRecord } from "@/lib/types";

export const REP_COLORS = [
  "#2563eb", // blue
  "#059669", // emerald
  "#ea580c", // orange
  "#9333ea", // purple
  "#e11d48", // rose
  "#0891b2", // cyan
  "#ca8a04", // amber
  "#4f46e5", // indigo
];

export function getRepColor(index: number): string {
  return REP_COLORS[index % REP_COLORS.length];
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface LiveMapProps {
  dealers: Dealer[];
  reps: Rep[];
  beats: BeatPlan[];
  repColorMap: Record<string, string>;
  selectedRepIds: string[];
  repLocations: RepLocation[];
  scans: ScanRecord[];
}

export function LiveMap({
  dealers,
  reps,
  beats,
  repColorMap,
  selectedRepIds,
  repLocations,
  scans,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);

  useEffect(() => {
    let mounted = true;

    async function initMap() {
      if (!containerRef.current || mapRef.current) return;
      const L = (await import("leaflet")).default;
      if (!mounted || !containerRef.current) return;

      const map = L.map(containerRef.current).setView([6.9271, 79.8612], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerGroupRef.current = group;
    }

    initMap();

    return () => {
      mounted = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    async function renderMarkers() {
      const map = mapRef.current;
      const group = layerGroupRef.current;
      if (!map || !group) return;

      const L = (await import("leaflet")).default;
      group.clearLayers();

      const bounds: [number, number][] = [];
      const selectedSet = new Set(selectedRepIds);

      // 1. Dealer pins with PERMANENT shop name + dealer code + assigned rep labels
      const isFilteringReps = selectedRepIds.length < reps.length;
      dealers.forEach((dealer) => {
        if (dealer.latitude == null || dealer.longitude == null) return;

        const beatForDealer = beats.find((b) => b.dealer_id === dealer.id);
        const repIdForDealer =
          beatForDealer?.rep_id ?? dealer.created_by_rep_id ?? null;

        if (isFilteringReps) {
          const scannedBySelected = scans.some(
            (s) => s.dealer_id === dealer.id && selectedSet.has(s.rep_id)
          );
          const ownedBySelected =
            repIdForDealer !== null && selectedSet.has(repIdForDealer);
          if (!ownedBySelected && !scannedBySelected) return;
        }

        bounds.push([dealer.latitude, dealer.longitude]);

        const shopIcon = L.divIcon({
          className: "shop-custom-icon",
          html: `<div style="
            width: 30px;
            height: 30px;
            border-radius: 8px;
            background: #ffffff;
            border: 1.5px solid #cbd5e1;
            overflow: hidden;
            box-shadow: 0 2px 6px rgba(0,0,0,0.22);
            display: flex;
            align-items: center;
            justify-content: center;
          "><img src="/shop-marker.jpg" style="width:100%;height:100%;object-fit:contain;" /></div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });

        const marker = L.marker([dealer.latitude, dealer.longitude], {
          icon: shopIcon,
        });

        const assignedRep = repIdForDealer
          ? reps.find((r) => r.id === repIdForDealer)
          : null;

        marker.bindTooltip(
          `<div style="line-height:1.25;">
            <div style="font-size:11px;font-weight:700;color:#0f172a;">${dealer.dealer_code} • ${dealer.shop_name}</div>
            ${
              assignedRep
                ? `<div style="font-size:10px;font-weight:600;color:#059669;">👤 ${assignedRep.full_name}</div>`
                : ""
            }
          </div>`,
          {
            permanent: true,
            direction: "top",
            offset: [0, -16],
            className: "shop-label-tooltip",
          }
        );

        marker.bindPopup(
          `<div style="font-size:12px;">
            <strong>🏪 ${dealer.shop_name}</strong><br/>
            Code: ${dealer.dealer_code}<br/>
            Owner: ${dealer.owner_name ?? "-"}<br/>
            Geofence: ${dealer.geofence_radius_m}m
          </div>`
        );
        marker.addTo(group);
      });

      // 2. Group scans chronologically per selected rep to draw ROUTE LINES & NUMBERED STOPS (1, 2, 3...)
      const scansByRep = new Map<string, ScanRecord[]>();
      const chronological = [...scans].sort(
        (a, b) =>
          new Date(a.scanned_at).getTime() - new Date(b.scanned_at).getTime()
      );

      chronological.forEach((scan) => {
        if (!selectedSet.has(scan.rep_id)) return;
        if (!scansByRep.has(scan.rep_id)) scansByRep.set(scan.rep_id, []);
        scansByRep.get(scan.rep_id)!.push(scan);
      });

      scansByRep.forEach((repScans, repId) => {
        const color = repColorMap[repId] ?? "#2563eb";
        const routeCoords: [number, number][] = repScans.map((s) => [
          s.latitude,
          s.longitude,
        ]);

        if (routeCoords.length >= 2) {
          L.polyline(routeCoords, {
            color,
            weight: 4,
            opacity: 0.85,
            dashArray: "6, 4",
          }).addTo(group);
        }

        // Numbered stops (1, 2, 3...)
        repScans.forEach((scan, idx) => {
          bounds.push([scan.latitude, scan.longitude]);
          const stopNumber = idx + 1;
          const isAlert = !scan.is_within_geofence || scan.is_mock_location;
          const ringColor = isAlert ? "#dc2626" : color;

          const icon = L.divIcon({
            className: "numbered-stop-icon",
            html: `<div style="
              width: 26px;
              height: 26px;
              border-radius: 9999px;
              background: #ffffff;
              border: 3px solid ${ringColor};
              color: #0f172a;
              font-weight: 800;
              font-size: 11px;
              display: flex;
              align-items: center;
              justify-content: center;
              box-shadow: 0 2px 6px rgba(0,0,0,0.22);
            ">${stopNumber}</div>`,
            iconSize: [26, 26],
            iconAnchor: [13, 13],
          });

          const marker = L.marker([scan.latitude, scan.longitude], { icon });
          marker.bindPopup(
            `<div style="font-size:12px;">
              <strong>#${stopNumber} • ${scan.dealers?.shop_name ?? "Shop"}</strong><br/>
              Rep: ${scan.reps?.full_name ?? "-"}<br/>
              Type: ${scan.check_type === "check_in" ? "Check-In" : "Check-Out"}<br/>
              Time: ${new Date(scan.scanned_at).toLocaleString()}<br/>
              Distance: ${scan.distance_m != null ? `${Math.round(scan.distance_m)}m` : "N/A"}<br/>
              ${isAlert ? '<span style="color:#dc2626;font-weight:700;">⚠️ Out of Range / Mock GPS</span>' : '<span style="color:#059669;font-weight:600;">✅ Verified</span>'}
            </div>`
          );
          marker.addTo(group);
        });
      });

      // 3. Live Rep Avatars (distinct colored badge with initials + name label)
      repLocations.forEach((loc) => {
        if (!selectedSet.has(loc.rep_id)) return;
        bounds.push([loc.latitude, loc.longitude]);

        const repObj = reps.find((r) => r.id === loc.rep_id);
        const repName = loc.reps?.full_name ?? repObj?.full_name ?? "Rep";
        const color = repColorMap[loc.rep_id] ?? "#059669";
        const initials = getInitials(repName);
        const avatarUrl = repObj?.avatar_url;
        const isMock = loc.is_mock_location;

        const innerAvatar = avatarUrl
          ? `<img src="${avatarUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:9999px;" />`
          : initials;

        const now = new Date();
        const upd = new Date(loc.updated_at);
        const sameDay =
          upd.getFullYear() === now.getFullYear() &&
          upd.getMonth() === now.getMonth() &&
          upd.getDate() === now.getDate();
        const sevenPmToday = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          19,
          0,
          0
        ).getTime();
        const autoOfflinedAt7Pm =
          now.getTime() >= sevenPmToday && upd.getTime() < sevenPmToday;
        const isOnDuty =
          loc.is_on_duty === true && sameDay && !autoOfflinedAt7Pm;
        const ringColor = isMock ? "#dc2626" : isOnDuty ? "#10b981" : "#dc2626";

        const avatarIcon = L.divIcon({
          className: "rep-avatar-icon",
          html: `<div style="position:relative;display:flex;flex-direction:column;align-items:center;">
            <div style="
              width: 40px;
              height: 40px;
              border-radius: 9999px;
              background: ${color};
              color: #ffffff;
              border: 4px solid ${ringColor};
              overflow: hidden;
              font-weight: 800;
              font-size: 12px;
              display: flex;
              align-items: center;
              justify-content: center;
              box-shadow: 0 3px 10px rgba(0,0,0,0.35);
            ">${innerAvatar}</div>
            <div style="
              margin-top: 2px;
              background: #0f172a;
              color: #ffffff;
              font-size: 10px;
              font-weight: 600;
              padding: 1px 6px;
              border-radius: 9999px;
              white-space: nowrap;
              box-shadow: 0 1px 4px rgba(0,0,0,0.25);
            ">${isOnDuty ? "🟢" : "🔴"} ${repName}</div>
          </div>`,
          iconSize: [90, 56],
          iconAnchor: [45, 20],
        });

        const marker = L.marker([loc.latitude, loc.longitude], {
          icon: avatarIcon,
          zIndexOffset: 1000,
        });
        const battText =
          loc.battery_pct != null ? ` • 🔋 ${loc.battery_pct}%` : "";
        const gpsOffText =
          loc.gps_enabled === false
            ? '<br/><span style="color:#dc2626;font-weight:bold;">⚠️ GPS Turned OFF!</span>'
            : "";

        marker.bindPopup(
          `<div style="font-size:12px;">
            <strong>👤 ${repName}</strong> (${repObj?.employee_code ?? "-"})<br/>
            Duty: ${isOnDuty ? '<span style="color:#059669;font-weight:700;">● Online (On Duty)</span>' : '<span style="color:#dc2626;font-weight:700;">● Offline (Off Duty)</span>'}${battText}<br/>
            Last Ping: ${new Date(loc.updated_at).toLocaleString()}${gpsOffText}<br/>
            ${isMock ? '<span style="color:#dc2626;font-weight:bold;">⚠️ Mock GPS Detected</span>' : "✅ Live GPS"}
          </div>`
        );
        marker.addTo(group);
      });

      if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      }
    }

    renderMarkers();
  }, [dealers, reps, beats, repColorMap, selectedRepIds, repLocations, scans]);

  return (
    <div className="relative w-full h-[520px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      <div ref={containerRef} className="w-full h-full z-0" />
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur px-3 py-1.5 rounded-lg shadow text-xs flex flex-wrap items-center gap-3 border border-slate-200">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" /> Live Rep
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-blue-500 inline-block" /> Dealer Shop
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-full bg-white border-2 border-blue-600 text-[9px] font-bold inline-flex items-center justify-center">
            1
          </span>
          Route Stop
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-0.5 bg-blue-600 inline-block" /> Route Line
        </span>
      </div>
    </div>
  );
}
