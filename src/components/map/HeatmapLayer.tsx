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

  // The plugin reads the map inside a requestAnimationFrame and crashes if
  // the layer outlives its map instance, so clear it eagerly on unmount
  // and guard scheduled redraws below.
  useEffect(() => {
    if (!visible) {
      if (layerRef.current) {
        map.removeLayer(layerRef.current);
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

  // Clean up if the map unmounts while the layer is attached.
  useEffect(() => {
    return () => {
      if (layerRef.current) {
        map.removeLayer(layerRef.current);
        layerRef.current = null;
      }
    };
  }, [map]);

  // Cancel any redraw the plugin scheduled before the map went away.
  useEffect(() => {
    return () => {
      if (layerRef.current) {
        layerRef.current.redraw = () => {};
        layerRef.current._redraw = () => {};
        layerRef.current._map = null;
      }
    };
  }, []);

  return null;
}
