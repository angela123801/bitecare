import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import { createHeatLayer } from '@/lib/leafletHeat';
import { HEAT_GRADIENT, type HeatLatLng } from '@/lib/heatmap';

interface HeatmapLayerProps {
  points: HeatLatLng[];
  visible: boolean;
}

export default function HeatmapLayer({ points, visible }: HeatmapLayerProps) {
  const map = useMap();
  const layerRef = useRef<ReturnType<typeof createHeatLayer> | null>(null);

  useEffect(() => {
    if (!visible) {
      if (layerRef.current) {
        const layer = layerRef.current;
        const internals = layer as unknown as { _frame: number | null };
        if (internals._frame !== null) {
          window.cancelAnimationFrame(internals._frame);
          internals._frame = null;
        }
        map.removeLayer(layer);
        layerRef.current = null;
      }
      return;
    }

    if (!layerRef.current) {
      layerRef.current = createHeatLayer(points, {
        radius: 32,
        blur: 22,
        maxZoom: 17,
        minOpacity: 0.3,
        gradient: HEAT_GRADIENT,
      });
      layerRef.current.addTo(map);
    } else {
      layerRef.current.setLatLngs(points);
    }
  }, [map, visible, points]);

  useEffect(() => {
    return () => {
      if (layerRef.current) {
        const layer = layerRef.current;
        const internals = layer as unknown as { _frame: number | null };
        if (internals._frame !== null) {
          window.cancelAnimationFrame(internals._frame);
          internals._frame = null;
        }
        map.removeLayer(layer);
        layerRef.current = null;
      }
    };
  }, [map]);

  return null;
}
