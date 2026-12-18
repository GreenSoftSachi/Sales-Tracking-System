"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";
import type { Dealer, RepLocation, ScanRecord } from "@/lib/types";

interface LiveMapProps {
  dealers: Dealer[];
  repLocations: RepLocation[];
  recentScans: ScanRecord[];
}

export function LiveMap({ dealers, repLocations, recentScans }: LiveMapProps) {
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

      // Dealer pins (blue)
      dealers.forEach((dealer) => {
        if (dealer.latitude == null || dealer.longitude == null) return;
        bounds.push([dealer.latitude, dealer.longitude]);

        const marker = L.circleMarker([dealer.latitude, dealer.longitude], {
          radius: 7,
          color: "#1d4ed8",
          fillColor: "#3b82f6",
          fillOpacity: 0.85,
          weight: 2,
        });
        marker.bindPopup(
          `<div style="font-size:12px;">
            <strong>🏪 ${dealer.shop_name}</strong><br/>
            Code: ${dealer.dealer_code}<br/>
            Owner: ${dealer.owner_name ?? "-"}<br/>
            Radius: ${dealer.geofence_radius_m}m
          </div>`
        );
        marker.addTo(group);
      });

      // Live Rep pins (emerald or red if mock GPS)
      repLocations.forEach((loc) => {
        bounds.push([loc.latitude, loc.longitude]);
        const repName = loc.reps?.full_name ?? "Sales Rep";
        const isMock = loc.is_mock_location;

        const marker = L.circleMarker([loc.latitude, loc.longitude], {
          radius: 9,
          color: isMock ? "#991b1b" : "#065f46",
          fillColor: isMock ? "#ef4444" : "#10b981",
          fillOpacity: 0.95,
          weight: 3,
        });
        marker.bindPopup(
          `<div style="font-size:12px;">
            <strong>👤 ${repName}</strong><br/>
            Updated: ${new Date(loc.updated_at).toLocaleString()}<br/>
            ${isMock ? '<span style="color:#dc2626;font-weight:bold;">⚠️ Mock GPS Detected</span>' : "✅ Live GPS"}
          </div>`
        );
        marker.addTo(group);
      });

      // Latest scan pins (amber pulse)
      recentScans.slice(0, 15).forEach((scan) => {
        bounds.push([scan.latitude, scan.longitude]);
        const marker = L.circleMarker([scan.latitude, scan.longitude], {
          radius: 5,
          color: "#b45309",
          fillColor: "#f59e0b",
          fillOpacity: 0.8,
          weight: 1.5,
        });
        marker.bindPopup(
          `<div style="font-size:12px;">
            <strong>📍 ${scan.dealers?.shop_name ?? "Shop Scan"}</strong><br/>
            Rep: ${scan.reps?.full_name ?? "-"}<br/>
            Time: ${new Date(scan.scanned_at).toLocaleString()}<br/>
            Distance: ${scan.distance_m != null ? `${Math.round(scan.distance_m)}m` : "N/A"}
          </div>`
        );
        marker.addTo(group);
      });

      if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
      }
    }

    renderMarkers();
  }, [dealers, repLocations, recentScans]);

  return (
    <div className="relative w-full h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      <div ref={containerRef} className="w-full h-full z-0" />
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur px-3 py-1.5 rounded-lg shadow text-xs flex items-center gap-3 border border-slate-200">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Live Rep
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" /> Dealer Shop
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Recent Scan
        </span>
      </div>
    </div>
  );
}
