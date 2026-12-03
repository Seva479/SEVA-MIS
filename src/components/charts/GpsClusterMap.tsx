import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface GpsPoint {
  id: string;
  lat: number;
  lng: number;
  status: string;
  label: string;
  collector: string;
  formName: string;
  createdAt: string;
}

interface GpsClusterMapProps {
  points: GpsPoint[];
  heightClass?: string;
}

const STATUS_COLOR: Record<string, string> = {
  verified: '#16A34A',
  submitted: '#0F766E',
  flagged: '#D97706',
  rejected: '#DC2626',
};

export const GpsClusterMap: React.FC<GpsClusterMapProps> = ({
  points,
  heightClass = 'h-80',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [20.5937, 78.9629],
      zoom: 5,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (points.length === 0) return;

    const bounds = L.latLngBounds([]);
    for (const pt of points) {
      const color = STATUS_COLOR[pt.status] || '#0F766E';
      const marker = L.circleMarker([pt.lat, pt.lng], {
        radius: 7,
        fillColor: color,
        color: '#FFFFFF',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.85,
      });

      const dateStr = new Date(pt.createdAt).toLocaleDateString();
      const safeLabel = pt.label.replace(/[<>&"']/g, '');
      const safeForm = pt.formName.replace(/[<>&"']/g, '');
      const safeCollector = pt.collector.replace(/[<>&"']/g, '');

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45;">
          <div style="font-weight:600;color:#0f172a;">${safeLabel}</div>
          <div style="color:#475569;">${safeForm}</div>
          <div style="color:#64748b;margin-top:4px;">By ${safeCollector} · ${dateStr}</div>
          <div style="font-family:monospace;font-size:11px;color:#0f766e;margin-top:2px;">${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}</div>
        </div>`
      );
      marker.addTo(layer);
      bounds.extend([pt.lat, pt.lng]);
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
    }
  }, [points]);

  return (
    <div className={`relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full" />
      {points.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-50/80 text-sm text-slate-500">
          No geo-tagged field submissions in this date range.
        </div>
      )}
    </div>
  );
};
